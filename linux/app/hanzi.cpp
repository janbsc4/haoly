#include "hanzi.h"

#include <QApplication>
#include <QClipboard>
#include <QContextMenuEvent>
#include <QJsonArray>
#include <QMenu>
#include <QPainter>
#include <QTextBoundaryFinder>

#include "look.h"

static bool isHan(const QString &character) {
    return !character.isEmpty() && QChar::script(character.toUcs4().first()) == QChar::Script_Han;
}

Hanzi::Hanzi(const QJsonObject &chinese, qreal scale, bool showsPinyin, Qt::Alignment alignment)
    : m_text(chinese["hanzi"]["text"].toString()),
      m_font(Look::hanziFont(scale)),
      m_readingFont(Look::font(qMax(0.95, scale * 0.32), QFont::Medium)),
      m_hasReadings(showsPinyin && !needsPinyinLine(chinese)),
      m_alignment(alignment) {
    const QJsonArray names = chinese["hanzi"]["names"].toArray();
    const auto isName = [&names](qsizetype position) {
        for (const QJsonValue name : names) {
            if (position >= name[0].toInt() && position < name[0].toInt() + name[1].toInt()) return true;
        }
        return false;
    };

    QTextBoundaryFinder finder(QTextBoundaryFinder::Grapheme, m_text);
    bool afterHan = false;
    for (qsizetype start = 0, end; (end = finder.toNextBoundary()) != -1; start = end) {
        const QString character = m_text.mid(start, end - start);
        const bool startsWord = isHan(character) || (afterHan && character.front().isLetterOrNumber());
        if (startsWord || m_clusters.isEmpty()) {
            m_clusters.append({character, {}, isName(start)});
            afterHan = isHan(character);
        } else {
            m_clusters.last().text += character;
        }
    }

    const QFontMetricsF metrics(m_font), readingMetrics(m_readingFont);
    const QJsonArray readings = m_hasReadings ? chinese["readings"].toArray() : QJsonArray();
    qsizetype used = 0;
    for (Cluster &cluster : m_clusters) {
        const QString first = cluster.text.left(cluster.text.front().isHighSurrogate() ? 2 : 1);
        cluster.textWidth = metrics.horizontalAdvance(cluster.text);
        if (!isHan(first)) continue;
        cluster.characterWidth = metrics.horizontalAdvance(first);
        if (used >= readings.size()) continue;
        cluster.reading = readings[used++].toString();
        cluster.readingWidth = readingMetrics.horizontalAdvance(cluster.reading) + readingMetrics.averageCharWidth() * 0.6;
    }

    QSizePolicy policy(QSizePolicy::Preferred, QSizePolicy::Fixed);
    policy.setHeightForWidth(true);
    setSizePolicy(policy);
    setAccessibleName(m_text);
}

qreal Hanzi::width(const QList<Cluster> &line) {
    qreal width = 0;
    for (const Cluster &cluster : line) width += cluster.width();
    return width;
}

Hanzi::Lines Hanzi::filled(qreal width) const {
    Lines lines;
    qreal used = 0;
    for (const Cluster &cluster : m_clusters) {
        if (lines.isEmpty() || used + cluster.width() > width) {
            lines.append(QList<Cluster>());
            used = 0;
        }
        lines.last().append(cluster);
        used += cluster.width();
    }
    return lines;
}

Hanzi::Lines Hanzi::lines(qreal width) const {
    const Lines lines = filled(width);
    if (lines.size() < 2) return lines;
    // The narrowest width that takes no more lines.
    qreal tooNarrow = 0, narrowest = width;
    while (narrowest - tooNarrow > 1) {
        const qreal middle = (tooNarrow + narrowest) / 2;
        (filled(middle).size() > lines.size() ? tooNarrow : narrowest) = middle;
    }
    return filled(narrowest);
}

qreal Hanzi::lineHeight() const {
    return QFontMetricsF(m_font).height() + (m_hasReadings ? QFontMetricsF(m_readingFont).height() : 0);
}

qreal Hanzi::lineGap() const { return QFontMetricsF(m_font).height() * 0.1; }

int Hanzi::heightForWidth(int width) const {
    const qsizetype count = filled(width).size();
    return qCeil(count * lineHeight() + (count - 1) * lineGap());
}

QSize Hanzi::sizeHint() const { return {qCeil(width(m_clusters)) + 1, qCeil(lineHeight())}; }

QSize Hanzi::minimumSizeHint() const {
    qreal widest = 0;
    for (const Cluster &cluster : m_clusters) widest = qMax(widest, cluster.width());
    return {qCeil(widest) + 1, qCeil(lineHeight())};
}

void Hanzi::paintEvent(QPaintEvent *) {
    QPainter painter(this);
    const QFontMetricsF metrics(m_font), readingMetrics(m_readingFont);
    const qreal readingHeight = m_hasReadings ? readingMetrics.height() : 0;
    const QColor pinyin = Look::color(Look::Pinyin, palette()), name = Look::color(Look::ProperName, palette());
    qreal y = 0;
    for (const QList<Cluster> &line : lines(QWidget::width())) {
        qreal x = m_alignment & Qt::AlignHCenter ? (QWidget::width() - width(line)) / 2 : 0;
        for (const Cluster &cluster : line) {
            const qreal left = x + cluster.before();
            painter.setFont(m_font);
            painter.setPen(cluster.isName ? name : palette().color(QPalette::Text));
            painter.drawText(QPointF(left, y + readingHeight + metrics.ascent()), cluster.text);
            if (!cluster.reading.isEmpty()) {
                const qreal readingWidth = readingMetrics.horizontalAdvance(cluster.reading);
                painter.setFont(m_readingFont);
                painter.setPen(cluster.isName ? name : pinyin);
                painter.drawText(
                    QPointF(left + (cluster.characterWidth - readingWidth) / 2, y + readingMetrics.ascent()),
                    cluster.reading
                );
            }
            x += cluster.width();
        }
        y += lineHeight() + lineGap();
    }
}

void Hanzi::contextMenuEvent(QContextMenuEvent *event) {
    QMenu menu;
    const QString label = QCoreApplication::translate("QWidgetTextControl", "&Copy");
    QAction *copy = menu.addAction(Look::icon("edit-copy"), label);
    if (menu.exec(event->globalPos()) == copy) QApplication::clipboard()->setText(m_text);
}
