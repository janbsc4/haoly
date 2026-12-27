#pragma once
#include <QFont>
#include <QJsonArray>
#include <QJsonObject>
#include <QLabel>
#include <QPixmap>
#include <QStyledItemDelegate>
#include <QWidget>

class QBoxLayout;
class QPushButton;

// The little that Haoly adds to the look of the desktop: its raspberry as the accent, and the
// sheets that cards are on. Everything else is the desktop's style, font, palette and icons as
// they are: the app has no style sheets, and tests/linuxApp.test.ts keeps it so.
namespace Look {
enum Color { Pinyin, ProperName, Right, Wrong };

// The web app's colors, in the version that can be read on this palette.
QColor color(Color color, const QPalette &palette);
// Haoly's raspberry instead of the desktop's highlight, on its light or dark palette.
void useAccent();
// The desktop's font at another size.
QFont font(qreal scale, QFont::Weight weight = QFont::Normal);
QFont hanziFont(qreal scale);
// Brings a font when the system has none for Chinese.
void loadHanziFont(const QString &file);

QIcon icon(const QString &name, const QString &alternative = {});

// Text that wraps and can be selected. Links need QLabel::setTextFormat.
QLabel *label(const QString &text, qreal scale = 1, QFont::Weight weight = QFont::Normal);
QLabel *quiet(QLabel *label);
QLabel *centered(QLabel *label);
QLabel *colored(QLabel *label, Color color);
// Text of a card, whose proper names have a color of their own.
QLabel *label(const QJsonObject &styled, qreal scale = 1, QFont::Weight weight = QFont::Normal);

// A sheet of paper with round corners. A card lies on the window with a soft shadow, and an
// example on the card in a tint of the accent.
class Sheet : public QWidget {
public:
    enum Kind { Card, Example };
    // How far the shadow of a card reaches, inside the widget.
    static constexpr int shadow = 14;
    explicit Sheet(Kind kind);

protected:
    void paintEvent(QPaintEvent *event) override;

private:
    Kind m_kind;
};

// Marks what is selected, and fainter what the pointer is on, with a tint of the accent in one shape.
// Styles disagree on the color of a selected icon, and some make it white on a pale background.
class SelectionDelegate : public QStyledItemDelegate {
public:
    using QStyledItemDelegate::QStyledItemDelegate;
    void paint(QPainter *painter, const QStyleOptionViewItem &option, const QModelIndex &index) const override;
};

// The button that goes on, filled with the accent.
QPushButton *mainButton(const QString &text);
void clear(QLayout *layout);
// A column no wider than is good to read, in the middle of `parent`.
QBoxLayout *column(QWidget *parent, int width);
// The same, for something longer than the window.
QBoxLayout *scrollingColumn(QWidget *parent, int width);

// A pack as a red envelope: sealed with its Hanzi, or open with the card showing it.
QPixmap envelope(const QJsonObject &pack, const QString &content, int width, bool isOpen, qreal ratio);
// A card's picture. Drawn for light paper, so it brings some.
QPixmap picture(const QString &content, const QString &cardId, int side, qreal ratio);
}
