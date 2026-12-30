#pragma once
#include <QPixmap>
#include <QWidget>

// The last recall a card needed, as in `src/lib/masteryMoment.ts`: a picture of it gets a stamp and
// flies to Mastered. It lies over the window and takes no clicks, so that the learner can already
// go on with the next card, and it is gone once it has arrived.
class MasteryMoment : public QWidget {
    Q_OBJECT

public:
    // `from` and `to` are in `window`. Without `to` the card fades where it is.
    MasteryMoment(QWidget *window, const QPixmap &card, const QRect &from, const QRect &to);

protected:
    void paintEvent(QPaintEvent *event) override;

private:
    QPixmap m_card;
    QRectF m_from;
    QPointF m_goal;
    // False when the desktop has turned animations off.
    bool m_moves;
    int m_now = 0;
};
