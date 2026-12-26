#pragma once
#include <QFont>
#include <QJsonArray>
#include <QJsonObject>
#include <QLabel>
#include <QPixmap>
#include <QWidget>

class QBoxLayout;
class QPushButton;

// The little that Haoly adds to the look of the desktop. Everything else is its style, font,
// palette and icons as they are: the app has no style sheets, and tests/linuxApp.test.ts
// keeps it so.
namespace Look {
enum Color { Pinyin, ProperName, Right, Wrong };

// The web app's colors, in the version that can be read on this palette.
QColor color(Color color, const QPalette &palette);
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

// The button that goes on, as dialogs mark theirs.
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
