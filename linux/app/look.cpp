#include "look.h"

#include <QAbstractItemView>
#include <QApplication>
#include <QBoxLayout>
#include <QFontDatabase>
#include <QIcon>
#include <QPainter>
#include <QPainterPath>
#include <QPushButton>
#include <QScrollArea>
#include <QSvgRenderer>
#include <functional>

static bool isDark(const QPalette &palette) { return palette.color(QPalette::Base).lightness() < 128; }

QColor Look::color(Color color, const QPalette &palette) {
    static const char *const light[] = {"#a32c10", "#75428f", "#0c704e", "#a32c10"};
    static const char *const dark[] = {"#ff9d80", "#d5a8ee", "#5fd1a6", "#ff9d80"};
    return QColor((isDark(palette) ? dark : light)[color]);
}

static constexpr QRgb raspberry = 0xffc2185b;

void Look::useAccent() {
    const bool dark = isDark(QApplication::palette());
    // Only these roles. Qt takes the others from the desktop, also when it changes them.
    QPalette palette;
    palette.setColor(QPalette::Highlight, QColor(dark ? 0xffd6336f : raspberry));
    palette.setColor(QPalette::Accent, palette.color(QPalette::Highlight));
    palette.setColor(QPalette::HighlightedText, Qt::white);
    // Also what graphs are drawn with.
    palette.setColor(QPalette::Link, QColor(dark ? 0xffff8fb8 : raspberry));
    QApplication::setPalette(palette);
}

QFont Look::font(qreal scale, QFont::Weight weight) {
    QFont font = QApplication::font();
    if (font.pointSizeF() > 0) {
        font.setPointSizeF(font.pointSizeF() * scale);
    } else {
        font.setPixelSize(qRound(font.pixelSize() * scale));
    }
    font.setWeight(weight);
    return font;
}

static QString hanziFamily;

void Look::loadHanziFont(const QString &file) {
    const QStringList families = QFontDatabase::families(QFontDatabase::SimplifiedChinese);
    // A serif shows how a character is written, as the web and Mac apps do.
    for (const char *family : {"Noto Serif CJK SC", "Source Han Serif SC", "Noto Serif SC", "Noto Sans CJK SC", "Source Han Sans SC"}) {
        if (families.contains(QLatin1String(family))) {
            hanziFamily = QLatin1String(family);
            return;
        }
    }
    const int id = QFontDatabase::addApplicationFont(file);
    hanziFamily = QFontDatabase::applicationFontFamilies(id).value(0);
}

QFont Look::hanziFont(qreal scale) {
    QFont font = Look::font(scale, QFont::DemiBold);
    if (!hanziFamily.isEmpty()) font.setFamilies({hanziFamily, font.family()});
    return font;
}

QIcon Look::icon(const QString &name, const QString &alternative) {
    return QIcon::fromTheme(name, QIcon::fromTheme(alternative));
}

QLabel *Look::label(const QString &text, qreal scale, QFont::Weight weight) {
    auto *label = new QLabel(text);
    // Qt would guess, and Léi may write something that looks like HTML.
    label->setTextFormat(Qt::PlainText);
    label->setFont(font(scale, weight));
    label->setWordWrap(true);
    label->setTextInteractionFlags(Qt::TextSelectableByMouse | Qt::LinksAccessibleByMouse);
    // The keyboard answers the card instead.
    label->setFocusPolicy(Qt::NoFocus);
    return label;
}

// Keeps a label in a color that depends on the desktop's palette, also when that turns dark.
class Tint : public QObject {
public:
    using Choice = std::function<QColor(const QPalette &)>;

    Tint(QLabel *label, Choice choice) : QObject(label), m_label(label), m_choice(std::move(choice)) {
        setObjectName("tint");
        label->installEventFilter(this);
        // On a card, labels take the role of its text otherwise.
        label->setForegroundRole(QPalette::WindowText);
        apply();
    }

    bool eventFilter(QObject *, QEvent *event) override {
        if (event->type() == QEvent::PaletteChange) apply();
        return false;
    }

private:
    void apply() {
        QPalette palette = m_label->palette();
        const QColor color = m_choice(QApplication::palette());
        // Setting it is a change of palette as well.
        if (palette.color(QPalette::WindowText) == color) return;
        palette.setColor(QPalette::WindowText, color);
        m_label->setPalette(palette);
    }

    QLabel *m_label;
    Choice m_choice;
};

static QLabel *recolored(QLabel *label, Tint::Choice choice) {
    delete label->findChild<QObject *>("tint", Qt::FindDirectChildrenOnly);
    new Tint(label, std::move(choice));
    return label;
}

QLabel *Look::quiet(QLabel *label) {
    // Placeholders are paler than that, too pale for something worth reading.
    return recolored(label, [](const QPalette &palette) {
        QColor color = palette.color(QPalette::Text);
        color.setAlphaF(0.7f);
        return color;
    });
}

QLabel *Look::centered(QLabel *label) {
    label->setAlignment(Qt::AlignCenter);
    return label;
}

QLabel *Look::colored(QLabel *label, Color color) {
    return recolored(label, [color](const QPalette &palette) { return Look::color(color, palette); });
}

QLabel *Look::label(const QJsonObject &styled, qreal scale, QFont::Weight weight) {
    const QString text = styled["text"].toString();
    QString html;
    qsizetype done = 0;
    const QString color = Look::color(ProperName, QApplication::palette()).name();
    for (const QJsonValue range : styled["names"].toArray()) {
        const qsizetype start = range[0].toInt(), length = range[1].toInt();
        html += text.mid(done, start - done).toHtmlEscaped();
        html += "<font color=\"" + color + "\">" + text.mid(start, length).toHtmlEscaped() + "</font>";
        done = start + length;
    }
    QLabel *result = label(html + text.mid(done).toHtmlEscaped(), scale, weight);
    result->setTextFormat(Qt::RichText);
    return result;
}

QPushButton *Look::mainButton(const QString &text) {
    auto *button = new QPushButton(text);
    button->setDefault(true);
    QPalette palette = button->palette();
    for (const auto group : {QPalette::Active, QPalette::Inactive}) {
        palette.setColor(group, QPalette::Button, QColor(raspberry));
        palette.setColor(group, QPalette::ButtonText, Qt::white);
    }
    button->setPalette(palette);
    return button;
}

// MARK: What the desktop has no widget for

static QColor mixed(const QColor &color, const QColor &paper, qreal share) {
    const auto mix = [share](float a, float b) { return float(a * share + b * (1 - share)); };
    return QColor::fromRgbF(mix(color.redF(), paper.redF()), mix(color.greenF(), paper.greenF()), mix(color.blueF(), paper.blueF()));
}

Look::Sheet::Sheet(Kind kind) : m_kind(kind) {
    // For the text on it.
    setForegroundRole(QPalette::Text);
    if (kind == Card) setContentsMargins(shadow, shadow - 4, shadow, shadow + 4);
}

void Look::Sheet::paintEvent(QPaintEvent *) {
    QPainter painter(this);
    painter.setRenderHint(QPainter::Antialiasing);
    painter.setPen(Qt::NoPen);
    const QColor paper = palette().color(QPalette::Base);
    if (m_kind == Example) {
        painter.setBrush(mixed(palette().color(QPalette::Highlight), paper, isDark(palette()) ? 0.16 : 0.08));
        painter.drawRoundedRect(rect(), 12, 12);
        return;
    }
    const QRectF sheet = contentsRect();
    // Faint sheets over each other, closer together near the card, so that it fades outwards.
    painter.setBrush(QColor(0, 0, 0, isDark(palette()) ? 10 : 3));
    for (qreal step = 1; step > 0; step -= 0.1) {
        const qreal reach = (shadow - 4) * step * step;
        painter.drawRoundedRect(sheet.adjusted(-reach, 3 - reach, reach, 3 + reach), 16 + reach, 16 + reach);
    }
    // A hairline, for palettes whose window is as light as their paper.
    painter.setPen(QPen(mixed(palette().color(QPalette::Text), paper, 0.12), 1));
    painter.setBrush(paper);
    painter.drawRoundedRect(sheet.adjusted(0.5, 0.5, -0.5, -0.5), 16, 16);
}

void Look::SelectionDelegate::paint(QPainter *painter, const QStyleOptionViewItem &option, const QModelIndex &index) const {
    QStyleOptionViewItem item = option;
    const bool isSelected = option.state & QStyle::State_Selected, isHovered = option.state & QStyle::State_MouseOver;
    if (isSelected || isHovered) {
        const QColor accent = option.palette.color(QPalette::Highlight);
        // Each column of a row draws its part of the same shape.
        QRect shape = option.rect;
        const auto *view = qobject_cast<const QAbstractItemView *>(option.widget);
        if (view && view->selectionBehavior() == QAbstractItemView::SelectRows) {
            shape.setLeft(0);
            shape.setRight(view->viewport()->width() - 1);
        }
        painter->save();
        painter->setRenderHint(QPainter::Antialiasing);
        painter->setClipRect(option.rect);
        const QRectF mark = QRectF(shape).adjusted(4, 1, -4, -1);
        const qreal strength = !isSelected ? 0.5 : isHovered ? 1.4 : 1;
        painter->setPen(Qt::NoPen);
        painter->setBrush(mixed(accent, option.palette.color(QPalette::Base), strength * (isDark(option.palette) ? 0.35 : 0.14)));
        painter->drawRoundedRect(mark, 8, 8);
        if (isSelected && view && view->hasFocus()) {
            // Within the mark, which stays as large as the others.
            painter->setPen(QPen(accent, 1.5));
            painter->setBrush(Qt::NoBrush);
            painter->drawRoundedRect(mark.adjusted(0.75, 0.75, -0.75, -0.75), 7.25, 7.25);
        }
        painter->restore();
    }
    if (isSelected) item.font.setWeight(QFont::DemiBold);
    // The style would draw its own marks, in another shape.
    item.state &= ~(QStyle::State_Selected | QStyle::State_HasFocus | QStyle::State_MouseOver);
    QStyledItemDelegate::paint(painter, item, index);
}

void Look::clear(QLayout *layout) {
    while (QLayoutItem *item = layout->takeAt(0)) {
        if (item->layout()) clear(item->layout());
        if (QWidget *widget = item->widget()) {
            widget->hide();
            widget->deleteLater();
        }
        delete item;
    }
}

QBoxLayout *Look::column(QWidget *parent, int width) {
    auto *outer = new QHBoxLayout(parent);
    auto *middle = new QWidget;
    middle->setMaximumWidth(width);
    outer->addStretch(1);
    outer->addWidget(middle, 1000);
    outer->addStretch(1);
    auto *column = new QVBoxLayout(middle);
    column->setSpacing(column->spacing() * 2);
    return column;
}

QBoxLayout *Look::scrollingColumn(QWidget *parent, int width) {
    auto *outer = new QVBoxLayout(parent);
    outer->setContentsMargins(0, 0, 0, 0);
    auto *area = new QScrollArea;
    area->setFrameShape(QFrame::NoFrame);
    area->setWidgetResizable(true);
    area->setHorizontalScrollBarPolicy(Qt::ScrollBarAlwaysOff);
    area->setFocusPolicy(Qt::NoFocus);
    // Without a background of its own, also in styles that give views the color of a list.
    area->viewport()->setAutoFillBackground(false);
    auto *inside = new QWidget;
    area->setWidget(inside);
    inside->setAutoFillBackground(false);
    outer->addWidget(area);
    return column(inside, width);
}

static QPixmap blank(QSize size, qreal ratio) {
    QPixmap pixmap(size * ratio);
    pixmap.setDevicePixelRatio(ratio);
    pixmap.fill(Qt::transparent);
    return pixmap;
}

// The same drawing as `PackEnvelope.tsx`, 132 wide and 200 high.
QPixmap Look::envelope(const QJsonObject &pack, const QString &content, int width, bool isOpen, qreal ratio) {
    const qreal scale = width / 132.0;
    const int above = isOpen ? 14 : 0;
    QPixmap pixmap = blank({width, qRound(214 * scale)}, ratio);
    const QJsonObject colors = pack["colors"].toObject();
    const auto color = [&colors](const char *name) { return QColor(colors[QLatin1String(name)].toString()); };

    QPainter painter(&pixmap);
    painter.setRenderHint(QPainter::Antialiasing);
    painter.scale(scale, scale);
    painter.translate(0, 14);
    painter.setPen(Qt::NoPen);

    QPainterPath outline;
    outline.addRoundedRect(QRectF(0, 0, 132, 200), 12, 12);
    painter.fillPath(outline, color("deep"));

    const auto hanzi = [&](QRectF box, int size, const char *colorName) {
        QFont font = hanziFont(1);
        font.setPixelSize(size);
        painter.setFont(font);
        painter.setPen(color(colorName));
        painter.drawText(box, Qt::AlignCenter, pack["mark"].toString());
        painter.setPen(Qt::NoPen);
    };
    if (isOpen) {
        painter.setBrush(QColor("#fffcfb"));
        painter.drawRoundedRect(QRectF(17, -above, 98, 120), 8, 8);
        hanzi(QRectF(17, -above, 98, 62), 44, "deep");
    }
    painter.setClipPath(outline);
    QSvgRenderer(content + "/Packs/" + pack["id"].toString() + ".svg").render(&painter, QRectF(0, 0, 132, 200));
    if (!isOpen) {
        QPainterPath flap;
        flap.lineTo(132, 0);
        flap.lineTo(132, 34);
        flap.quadTo(66, 88, 0, 34);
        flap.closeSubpath();
        painter.fillPath(flap, color("flap"));
        painter.setBrush(color("seal"));
        painter.drawEllipse(QRectF(41, 31, 50, 50));
        hanzi(QRectF(41, 31, 50, 50), 32, "mark");
    }
    return pixmap;
}

QPixmap Look::picture(const QString &content, const QString &cardId, int side, qreal ratio) {
    QPixmap pixmap = blank({side, side}, ratio);
    QPainter painter(&pixmap);
    painter.setRenderHint(QPainter::Antialiasing);
    painter.setPen(Qt::NoPen);
    if (isDark(QApplication::palette())) {
        painter.setBrush(QColor("#f7e8ec"));
        painter.drawRoundedRect(QRectF(0, 0, side, side), side / 8.0, side / 8.0);
    }
    const qreal margin = side / 12.0;
    QSvgRenderer(content + "/Pictures/" + cardId + ".svg")
        .render(&painter, QRectF(margin, margin, side - 2 * margin, side - 2 * margin));
    return pixmap;
}
