#include <QBoxLayout>
#include <QDate>
#include <QGridLayout>
#include <QGroupBox>
#include <QLabel>
#include <QLocale>
#include <QMouseEvent>
#include <QPainter>
#include <QProgressBar>
#include <QPushButton>
#include <QTabBar>
#include <QToolTip>
#include <functional>

#include "look.h"
#include "pages.h"

namespace {
// A drawing of days or weeks that tells about the one under the pointer.
class Chart : public QWidget {
public:
    using Draw = std::function<void(QPainter &, const QRectF &area)>;

    Chart(const QString &name, int height, const QStringList &words, Draw draw)
        : m_words(words), m_draw(std::move(draw)) {
        setFixedHeight(height);
        setMouseTracking(true);
        setAccessibleName(name);
        setAccessibleDescription(words.join("; "));
    }

    static constexpr int left = 40, right = 44;

protected:
    QRectF area() const {
        const int text = fontMetrics().height();
        return QRectF(rect()).adjusted(left, text / 2.0, -right, -1.5 * text);
    }

    void paintEvent(QPaintEvent *) override {
        QPainter painter(this);
        painter.setRenderHint(QPainter::Antialiasing);
        m_draw(painter, area());
        if (m_pointed < 0) return;
        const qreal x = area().left() + area().width() * m_pointed / qMax<qsizetype>(1, m_words.size() - 1);
        painter.setPen(QPen(palette().color(QPalette::Text), 1, Qt::DotLine));
        painter.drawLine(QPointF(x, area().top()), QPointF(x, area().bottom()));
    }

    void mouseMoveEvent(QMouseEvent *event) override {
        const qreal share = (event->position().x() - area().left()) / area().width();
        m_pointed = qBound(0, qRound(share * (m_words.size() - 1)), int(m_words.size()) - 1);
        QToolTip::showText(event->globalPosition().toPoint(), m_words[m_pointed], this);
        update();
    }

    void leaveEvent(QEvent *) override {
        m_pointed = -1;
        update();
    }

private:
    QStringList m_words;
    Draw m_draw;
    int m_pointed = -1;
};

void drawText(QPainter &painter, QPointF at, Qt::Alignment alignment, const QString &text) {
    QRectF box(at.x() - 200, at.y() - 20, 400, 40);
    if (alignment & Qt::AlignLeft) box.moveLeft(at.x());
    if (alignment & Qt::AlignRight) box.moveRight(at.x());
    painter.drawText(box, int(alignment | Qt::AlignVCenter), text);
}

// Lines across the chart with their numbers. Returns the height of a value.
std::function<qreal(qreal)> drawGrid(QPainter &painter, const QRectF &area, const QList<int> &ticks, const QString &unit) {
    const QPalette palette = painter.device()->devType() == QInternal::Widget
        ? static_cast<QWidget *>(painter.device())->palette() : QPalette();
    const int highest = ticks.last();
    const auto y = [area, highest](qreal value) { return area.bottom() - value / highest * area.height(); };
    QColor line = palette.color(QPalette::Text);
    line.setAlphaF(0.15f);
    for (const int tick : ticks) {
        painter.setPen(line);
        painter.drawLine(QPointF(area.left(), y(tick)), QPointF(area.right(), y(tick)));
        painter.setPen(palette.color(QPalette::PlaceholderText));
        drawText(painter, QPointF(area.left() - 8, y(tick)), Qt::AlignRight, QString::number(tick) + unit);
    }
    return y;
}

QList<int> integers(const QJsonValue &array) {
    QList<int> result;
    for (const QJsonValue value : array.toArray()) result += value.toInt();
    return result;
}

QColor faded(QColor color) {
    color.setAlphaF(0.4f);
    return color;
}
}

StatsPage::StatsPage(Core &core, Navigator &navigator)
    : m_core(core), m_navigator(navigator), m_layout(Look::scrollingColumn(this, 960)) {}

void StatsPage::refresh() {
    if (!isVisible()) return;
    const QJsonObject stats = m_core.ask("stats", m_range.isEmpty() ? QJsonObject() : QJsonObject{{"range", m_range}});
    setUpdatesEnabled(false);
    Look::clear(m_layout);
    if (stats["mastered"].toInt() + stats["learning"].toInt() > 0) {
        showBoard(m_layout, stats);
    } else {
        m_layout->addStretch();
        m_layout->addWidget(Look::centered(Look::label(m_core.text("stats.emptyTitle"), 1.5, QFont::DemiBold)));
        m_layout->addWidget(Look::centered(Look::quiet(Look::label(m_core.text("stats.emptyBody")))));
        QPushButton *study = Look::mainButton(m_core.text("goToStudy"));
        connect(study, &QPushButton::clicked, this, [this] { m_navigator.open("study"); });
        m_layout->addWidget(study, 0, Qt::AlignHCenter);
        m_layout->addStretch();
    }
    setUpdatesEnabled(true);
}

QString StatsPage::headline(const QJsonObject &stats) const {
    const int mastered = stats["mastered"].toInt(), gained = stats["gained"].toInt();
    if (mastered == 0) return m_core.counted("stats.learning", stats["learning"].toInt());
    const QString know = m_core.counted("stats.know", mastered);
    const bool isAll = gained == mastered, isEstimated = stats["estimatedBefore"].isString();
    // An estimate puts cards later than they were mastered, so it cannot tell that all of them are new.
    if (gained <= 0 || (isAll && isEstimated)) return know;
    const QString range = m_core.copy("stats.ranges")[stats["range"].toString().toInt()].toString();
    const QString more = isAll ? m_core.text("stats.gainedAll")
        : m_core.counted(isEstimated ? "stats.gainedAbout" : "stats.gained", gained);
    return know + ", " + more + ' '
        + m_core.text(isAll ? "stats.gainedAllRestTemplate" : "stats.gainedRestTemplate", {{"range", range}});
}

void StatsPage::showBoard(QBoxLayout *column, const QJsonObject &stats) {
    const QLocale names(m_core.locale());
    const auto day = [&names](const QJsonValue &day) {
        return names.toString(QDate::fromString(day.toString(), Qt::ISODate), "d MMM");
    };

    auto *ranges = new QTabBar;
    ranges->setAccessibleName(m_core.text("stats.rangeAria"));
    ranges->setDrawBase(false);
    for (const QJsonValue range : m_core.copy("stats.ranges").toArray()) ranges->addTab(range.toString());
    ranges->setCurrentIndex(stats["range"].toString().toInt());
    connect(ranges, &QTabBar::currentChanged, this, [this](int range) {
        m_range = QString::number(range);
        // The tabs are drawn anew as well, once this one is done with the click.
        QMetaObject::invokeMethod(this, &StatsPage::refresh, Qt::QueuedConnection);
    });
    column->addWidget(ranges, 0, Qt::AlignLeft);
    column->addWidget(Look::label(headline(stats), 1.8, QFont::DemiBold));

    // MARK: Mastered cards, with those still being learned on top

    // Highlights may be close to the background; links have to stand out from it.
    const QColor accent = palette().color(QPalette::Link);
    const QJsonArray curve = stats["curve"].toArray();
    QStringList points, labels;
    const bool isDaily = curve.size() < 40;
    for (qsizetype index = 0; index < curve.size(); ++index) {
        const QJsonValue point = curve[index];
        points += day(point["day"]) + "\n" + QString::number(point["mastered"].toInt()) + ' '
            + m_core.text("stats.mastered") + "\n" + QString::number(point["learning"].toInt()) + ' '
            + m_core.text("stats.stillLearning");
        const QDate date = QDate::fromString(point["day"].toString(), Qt::ISODate);
        const bool startsMonth = index > 0
            && date.month() != QDate::fromString(curve[index - 1]["day"].toString(), Qt::ISODate).month();
        labels += isDaily ? (index % 7 == 0 ? day(point["day"]) : QString()) : startsMonth ? names.toString(date, "MMM") : QString();
    }
    auto *legend = new QHBoxLayout;
    for (const bool isMastered : {true, false}) {
        QPixmap square(12, 12);
        square.fill(isMastered ? accent : faded(accent));
        auto *key = new QLabel;
        key->setPixmap(square);
        legend->addWidget(key);
        auto *label = new QLabel(m_core.text(isMastered ? "stats.mastered" : "stats.stillLearning"));
        legend->addWidget(label);
    }
    legend->addStretch();
    column->addLayout(legend);
    column->addWidget(new Chart(m_core.text("stats.curveAria"), 280, points,
        [curve, labels, accent, ticks = integers(stats["curveTicks"])](QPainter &painter, const QRectF &area) {
            const auto y = drawGrid(painter, area, ticks, {});
            const auto x = [&](qsizetype index) { return area.left() + area.width() * index / (curve.size() - 1); };
            for (qsizetype index = 0; index < labels.size(); ++index) {
                drawText(painter, QPointF(x(index), area.bottom() + painter.fontMetrics().height()), Qt::AlignHCenter, labels[index]);
            }
            QPolygonF mastered, both;
            for (qsizetype index = 0; index < curve.size(); ++index) {
                const int known = curve[index]["mastered"].toInt();
                mastered += QPointF(x(index), y(known));
                both += QPointF(x(index), y(known + curve[index]["learning"].toInt()));
            }
            painter.setPen(Qt::NoPen);
            painter.setBrush(accent);
            painter.drawPolygon(mastered + QPolygonF{area.bottomRight(), area.bottomLeft()});
            QPolygonF back = mastered;
            std::reverse(back.begin(), back.end());
            painter.setBrush(faded(accent));
            painter.drawPolygon(both + back);
        }));
    if (stats["estimatedBefore"].isString()) {
        column->addWidget(Look::quiet(Look::label(
            m_core.text("stats.estimatedTemplate", {{"day", day(stats["estimatedBefore"])}})
        )));
    }

    // MARK: Week by week

    const QJsonArray weeks = stats["weeks"].toArray();
    const auto week = [&](qsizetype index) {
        return index == weeks.size() - 1 ? m_core.text("stats.thisWeek")
                                         : m_core.text("stats.weekToTemplate", {{"day", day(weeks[index]["end"])}});
    };
    QStringList answered, remembered;
    int highest = 0, first = -1, last = -1;
    for (qsizetype index = 0; index < weeks.size(); ++index) {
        const int count = weeks[index]["answered"].toInt();
        highest = qMax(highest, count);
        answered += m_core.counted("stats.answered", count) + ' ' + week(index);
        const QJsonValue share = weeks[index]["remembered"];
        remembered += (share.isDouble() ? QString::number(share.toInt()) + "% " : "– ") + week(index);
        if (!share.isDouble()) continue;
        if (first < 0) first = share.toInt();
        last = share.toInt();
    }
    const auto drawWeeks = [start = day(weeks[0]["end"]), now = m_core.text("stats.thisWeek")](QPainter &painter, const QRectF &area) {
        const qreal y = area.bottom() + painter.fontMetrics().height();
        drawText(painter, QPointF(area.left(), y), Qt::AlignLeft, start);
        drawText(painter, QPointF(area.right() + Chart::right, y), Qt::AlignRight, now);
    };
    auto *panels = new QHBoxLayout;
    const auto addPanel = [&](const QString &title, const QString &detail, Chart *chart) {
        auto *panel = new QGroupBox(title);
        auto *inside = new QVBoxLayout(panel);
        inside->addWidget(Look::label(detail));
        if (chart) inside->addWidget(chart);
        inside->addStretch();
        panels->addWidget(panel, 1);
    };
    addPanel(
        m_core.text("stats.answeredTitle"), highest == 0 ? m_core.text("stats.answeredEmpty") : answered.last() + '.',
        highest == 0 ? nullptr : new Chart(m_core.text("stats.answeredTitle"), 180, answered,
            [weeks, accent, drawWeeks, ticks = integers(stats["answeredTicks"])](QPainter &painter, const QRectF &area) {
                const auto y = drawGrid(painter, area, ticks, {});
                drawWeeks(painter, area);
                const qreal slot = area.width() / qMax<qsizetype>(1, weeks.size() - 1), bar = qMin(24.0, slot * 0.6);
                painter.setPen(Qt::NoPen);
                painter.setBrush(accent);
                for (qsizetype index = 0; index < weeks.size(); ++index) {
                    const qreal top = y(weeks[index]["answered"].toInt());
                    painter.drawRect(QRectF(area.left() + slot * index - bar / 2, top, bar, area.bottom() - top));
                }
            })
    );
    addPanel(
        m_core.text("stats.rememberedTitle"),
        first < 0 ? m_core.text("stats.rememberedEmpty")
            : last > first ? m_core.text("stats.rememberedUpTemplate", {{"from", QString::number(first)}, {"to", QString::number(last)}}) + '.'
                           : m_core.text("stats.rememberedTemplate", {{"share", QString::number(last)}}),
        first < 0 ? nullptr : new Chart(m_core.text("stats.rememberedTitle"), 180, remembered,
            [weeks, accent, drawWeeks](QPainter &painter, const QRectF &area) {
                const auto y = drawGrid(painter, area, {0, 50, 100}, "%");
                drawWeeks(painter, area);
                // Weeks without enough answers leave no mark.
                QPolygonF known;
                for (qsizetype index = 0; index < weeks.size(); ++index) {
                    const QJsonValue share = weeks[index]["remembered"];
                    const qreal x = area.left() + area.width() * index / qMax<qsizetype>(1, weeks.size() - 1);
                    if (share.isDouble()) known += QPointF(x, y(share.toInt()));
                }
                painter.setPen(QPen(accent, 2.5));
                painter.setBrush(accent);
                painter.drawPolyline(known);
                for (const QPointF &point : std::as_const(known)) painter.drawEllipse(point, 3, 3);
            })
    );
    column->addLayout(panels);

    // MARK: Pack by pack

    auto *packs = new QGroupBox(m_core.text("stats.packsTitle"));
    auto *grid = new QGridLayout(packs);
    const QJsonArray rows = stats["packs"].toArray();
    for (int index = 0; index < rows.size(); ++index) {
        const int mastered = rows[index]["mastered"].toInt(), total = rows[index]["total"].toInt();
        const QString title = m_core.localized(m_core.pack(rows[index]["id"].toString())["title"]).toString();
        const QString progress = m_core.text(mastered == total ? "stats.packAllTemplate" : "stats.packSomeTemplate", {
            {"mastered", QString::number(mastered)}, {"total", QString::number(total)},
        });
        auto *bar = new QProgressBar;
        bar->setRange(0, total);
        bar->setValue(mastered);
        bar->setTextVisible(false);
        bar->setAccessibleName(title + ": " + progress);
        const int half = 4 * (index % 2);
        grid->addWidget(new QLabel(title), index / 2, half);
        grid->addWidget(bar, index / 2, half + 1);
        grid->addWidget(Look::quiet(new QLabel(progress)), index / 2, half + 2);
        grid->setColumnStretch(half + 1, 1);
    }
    grid->setColumnMinimumWidth(3, 24);
    column->addWidget(packs);
    column->addStretch();
}
