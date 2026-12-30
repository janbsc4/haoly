#include "mastery.h"

#include <QEasingCurve>
#include <QPainter>
#include <QStyle>
#include <QVariantAnimation>

#include "look.h"

// In milliseconds.
static constexpr int landing = 150, leaving = 400, arriving = 830, duration = 900;
static constexpr int stampSide = 134;

// How far `now` is from `start` to `end`.
static qreal share(int now, int start, int end, const QEasingCurve &curve = QEasingCurve::Linear) {
    return curve.valueForProgress(qBound(0.0, qreal(now - start) / (end - start), 1.0));
}

MasteryMoment::MasteryMoment(QWidget *window, const QPixmap &card, const QRect &from, const QRect &to)
    : QWidget(window), m_card(card), m_from(from), m_goal(to.isEmpty() ? from.center() : to.center()),
      m_moves(style()->styleHint(QStyle::SH_Widget_Animation_Duration, nullptr, this) > 0) {
    setAttribute(Qt::WA_TransparentForMouseEvents);
    setGeometry(window->rect());
    auto *clock = new QVariantAnimation(this);
    clock->setStartValue(0);
    clock->setEndValue(duration);
    clock->setDuration(duration);
    connect(clock, &QVariantAnimation::valueChanged, this, [this](const QVariant &now) {
        m_now = now.toInt();
        update();
    });
    connect(clock, &QVariantAnimation::finished, this, &QObject::deleteLater);
    clock->start();
    show();
    raise();
}

// 熟, for what one knows well. In the middle of where the painter is.
static void drawStamp(QPainter &painter, const QColor &color) {
    const auto square = [&painter](int side, int radius, const QColor &fill) {
        painter.setBrush(fill);
        painter.drawRoundedRect(QRectF(-side / 2.0, -side / 2.0, side, side), radius, radius);
    };
    painter.setPen(Qt::NoPen);
    square(stampSide, 31, color);
    square(stampSide - 10, 26, Qt::white);
    square(stampSide - 20, 21, color);
    QFont font = Look::hanziFont(1);
    font.setPixelSize(78);
    font.setWeight(QFont::Bold);
    painter.setFont(font);
    painter.setPen(Qt::white);
    painter.drawText(QRectF(-stampSide / 2.0, -stampSide / 2.0, stampSide, stampSide), Qt::AlignCenter, "熟");
}

void MasteryMoment::paintEvent(QPaintEvent *) {
    QPainter painter(this);
    painter.setRenderHints(QPainter::Antialiasing | QPainter::SmoothPixmapTransform);
    QPointF center = m_from.center();
    qreal size = 1;
    if (m_moves) {
        QEasingCurve flight(QEasingCurve::BezierSpline);
        flight.addCubicBezierSegment({0.55, 0}, {0.3, 1}, {1, 1});
        const qreal flown = share(m_now, leaving, arriving, flight);
        center += (m_goal - center) * flown;
        // The stamp presses it down.
        const qreal pressed = share(m_now, landing, landing + 45) - share(m_now, landing + 45, landing + 125);
        size = (1 - 0.025 * pressed) * (1 - 0.9 * flown);
        painter.setOpacity(1 - share(m_now, arriving, duration));
    } else {
        painter.setOpacity(1 - share(m_now, leaving, 700));
    }
    painter.translate(center);
    painter.scale(size, size);
    painter.drawPixmap(QRectF({-m_from.width() / 2, -m_from.height() / 2}, m_from.size()), m_card, m_card.rect());

    const qreal landed = m_moves ? share(m_now, 0, landing, QEasingCurve::InQuad) : 1;
    painter.setOpacity(painter.opacity() * landed);
    painter.scale(2.2 - 1.2 * landed, 2.2 - 1.2 * landed);
    painter.rotate(-9);
    drawStamp(painter, palette().color(QPalette::Highlight));
}
