#include <QBoxLayout>
#include <QButtonGroup>
#include <QFrame>
#include <QGridLayout>
#include <QKeyEvent>
#include <QLabel>
#include <QPainter>
#include <QProgressBar>
#include <QPushButton>
#include <QTabBar>
#include <QToolButton>

#include "look.h"
#include "pages.h"

static const QStringList kinds = {"tones", "pinyin", "meaning"};
static constexpr int neutral = 5;

ListenPage::ListenPage(Core &core, Speech &speech, Navigator &navigator)
    : m_core(core), m_speech(speech), m_navigator(navigator), m_kinds(new QTabBar) {
    setFocusPolicy(Qt::StrongFocus);
    QBoxLayout *layout = Look::scrollingColumn(this, 620);
    for (const QString &kind : kinds) m_kinds->addTab(core.text("listening.kinds." + kind));
    m_kinds->setExpanding(false);
    m_kinds->setDrawBase(false);
    m_kinds->setFocusPolicy(Qt::TabFocus);
    layout->addWidget(m_kinds, 0, Qt::AlignHCenter);
    m_body = new QVBoxLayout;
    m_body->setSpacing(layout->spacing());
    layout->addLayout(m_body, 1);
    connect(m_kinds, &QTabBar::currentChanged, this, &ListenPage::start);
}

void ListenPage::begin() {
    if (m_drill.isEmpty() || m_drill["total"].toInt() == 0) {
        start();
    } else {
        render();
    }
}

void ListenPage::start() {
    m_drill = m_core.ask("drill.start", {{"kind", kinds[m_kinds->currentIndex()]}});
    render();
    play();
}

void ListenPage::play(bool slowly) {
    if (m_drill["hanzi"].isString()) m_speech.say(m_drill["pinyin"].toString(), slowly);
}

void ListenPage::act(const char *command, const QJsonObject &arguments) {
    const bool wasAnswered = m_drill["isAnswered"].toBool();
    const int index = m_drill["index"].toInt();
    m_drill = m_core.ask(command, arguments);
    render();
    const bool isMiss = !wasAnswered && m_drill["isAnswered"].toBool() && !m_drill["wasRight"].toBool();
    // After a miss the word plays again, so the learner hears it knowing the answer.
    if (isMiss || m_drill["index"].toInt() != index) play();
}

void ListenPage::keyPressEvent(QKeyEvent *event) {
    const bool isAnswered = m_drill["isAnswered"].toBool();
    const int number = event->text().size() == 1 ? event->text().front().digitValue() : -1;
    if (m_speech.isMuted() || (event->modifiers() & ~Qt::KeypadModifier)) return QWidget::keyPressEvent(event);
    if (event->key() == Qt::Key_Space || event->key() == Qt::Key_Return || event->key() == Qt::Key_Enter) {
        if (!m_drill["hanzi"].isString()) {
            start();
        } else if (isAnswered) {
            act("drill.next");
        } else {
            play();
        }
    } else if (event->key() == Qt::Key_Backspace) {
        act("drill.undo");
    } else if (number >= 0 && !isAnswered) {
        if (m_drill["kind"].toString() == "tones") {
            act("drill.answer", {{"number", number == 0 ? neutral : number}});
        } else {
            act("drill.answer", {{"number", number - 1}});
        }
    } else {
        QWidget::keyPressEvent(event);
    }
}

void ListenPage::changeEvent(QEvent *event) {
    QWidget::changeEvent(event);
    // The tones are drawn in the color of the text.
    if (event->type() == QEvent::PaletteChange && isVisible()) {
        QMetaObject::invokeMethod(this, &ListenPage::render, Qt::QueuedConnection);
    }
}

void ListenPage::render() {
    setUpdatesEnabled(false);
    Look::clear(m_body);
    const auto message = [this](const QString &text, const QString &button, auto pressed) {
        m_body->addStretch();
        m_body->addWidget(Look::centered(Look::label(text, 1.2)));
        QPushButton *action = Look::mainButton(button);
        connect(action, &QPushButton::clicked, this, pressed);
        m_body->addWidget(action, 0, Qt::AlignHCenter);
        m_body->addStretch();
    };
    if (m_speech.isMuted()) {
        message(m_core.text("listening.muted"), m_core.text("listening.unmute"), [this] {
            m_speech.setMuted(false);
            // The window has a button that shows it.
            m_core.act("state");
            play();
        });
    } else if (m_drill["total"].toInt() == 0) {
        message(m_core.text("listening.empty"), m_core.text("packs.button"), [this] { m_navigator.open("packs"); });
    } else if (m_drill["hanzi"].isString()) {
        showQuestion(m_body);
    } else {
        showSummary(m_body);
    }
    setUpdatesEnabled(true);
    // The button that had the keyboard may be gone.
    setFocus();
}

// How the voice moves in each tone, on the web's 24 by 24 grid.
static QIcon contour(int tone, const QPalette &palette, qreal ratio) {
    static const QList<QPolygonF> shapes = {
        {{3, 5}, {21, 5}}, {{3, 13}, {21, 5}}, {{3, 9}, {10, 17}, {21, 6}}, {{3, 4}, {21, 20}}, {{12, 13}, {12.1, 13}},
    };
    QPixmap pixmap(QSize(24, 24) * ratio);
    pixmap.setDevicePixelRatio(ratio);
    pixmap.fill(Qt::transparent);
    QPainter painter(&pixmap);
    painter.setRenderHint(QPainter::Antialiasing);
    painter.setPen(QPen(palette.color(QPalette::ButtonText), 2.4, Qt::SolidLine, Qt::RoundCap, Qt::RoundJoin));
    painter.drawPolyline(shapes[tone - 1]);
    return pixmap;
}

void ListenPage::showQuestion(QBoxLayout *column) {
    const QString kind = m_drill["kind"].toString();
    const bool isAnswered = m_drill["isAnswered"].toBool();
    const int index = m_drill["index"].toInt() + 1, total = m_drill["total"].toInt();
    auto *progress = new QProgressBar;
    progress->setRange(0, total);
    progress->setValue(index);
    progress->setFormat(m_core.text(
        "listening.progressTemplate", {{"index", QString::number(index)}, {"total", QString::number(total)}}
    ));
    column->addWidget(progress);
    column->addStretch();
    column->addWidget(Look::centered(Look::label(m_core.text("listening.prompts." + kind), 1.5, QFont::DemiBold)));

    auto *sound = new QHBoxLayout;
    sound->addStretch();
    for (const bool slowly : {false, true}) {
        auto *play = new QPushButton(m_core.text(slowly ? "listening.slow" : "listening.play"));
        play->setIcon(Look::icon("audio-volume-high"));
        play->setFocusPolicy(Qt::TabFocus);
        connect(play, &QPushButton::clicked, this, [this, slowly] { this->play(slowly); });
        sound->addWidget(play);
    }
    sound->addStretch();
    column->addLayout(sound);

    if (kind == "tones") {
        const QJsonArray syllables = m_drill["syllables"].toArray();
        auto *word = new QHBoxLayout;
        word->addStretch();
        bool hasPicks = false;
        for (const QJsonValue syllable : syllables) {
            const bool isPicked = syllable["isPicked"].toBool();
            hasPicks |= isPicked;
            auto *box = new QVBoxLayout;
            QLabel *label = Look::centered(Look::label(syllable["text"].toString(), 2.2, QFont::Medium));
            label->setMinimumWidth(80);
            if (!isPicked) Look::quiet(label);
            if (isAnswered) Look::colored(label, syllable["isRight"].toBool() ? Look::Right : Look::Wrong);
            box->addWidget(label);
            QLabel *correct = Look::centered(Look::label(QString(), 1.2));
            if (isAnswered && !syllable["isRight"].toBool()) correct->setText(syllable["correct"].toString());
            box->addWidget(Look::colored(correct, Look::Right));
            word->addLayout(box);
        }
        word->addStretch();
        column->addLayout(word);

        auto *tones = new QHBoxLayout;
        tones->addStretch();
        for (int tone = 1; tone <= neutral; ++tone) {
            auto *button = new QToolButton;
            button->setToolButtonStyle(Qt::ToolButtonTextUnderIcon);
            button->setIcon(contour(tone, palette(), devicePixelRatioF()));
            button->setIconSize(QSize(24, 24));
            button->setText(tone == neutral ? m_core.text("listening.neutralShort") : QString::number(tone));
            const QString name = m_core.copy("listening.toneNames")[tone - 1].toString();
            button->setToolTip(name);
            button->setAccessibleName(name);
            button->setMinimumSize(68, 60);
            button->setEnabled(!isAnswered);
            button->setFocusPolicy(Qt::TabFocus);
            connect(button, &QToolButton::clicked, this, [this, tone] { act("drill.answer", {{"number", tone}}); });
            tones->addWidget(button);
        }
        auto *undo = new QToolButton;
        undo->setIcon(Look::icon("edit-clear-locationbar-rtl", "edit-clear"));
        undo->setMinimumSize(44, 60);
        undo->setText(m_core.text("listening.undo"));
        undo->setToolTip(undo->text());
        undo->setEnabled(hasPicks && !isAnswered);
        undo->setFocusPolicy(Qt::TabFocus);
        connect(undo, &QToolButton::clicked, this, [this] { act("drill.undo"); });
        tones->addWidget(undo);
        tones->addStretch();
        column->addLayout(tones);
    } else {
        auto *grid = new QGridLayout;
        const QJsonArray options = m_drill["options"].toArray();
        for (int option = 0; option < options.size(); ++option) {
            // Marked in words and not only in color.
            const bool isAnswer = option == m_drill["answer"].toInt();
            const bool isChoice = m_drill["choice"].isDouble() && option == m_drill["choice"].toInt();
            auto *button = new QPushButton(QString::number(option + 1) + "   " + options[option].toString());
            button->setFont(Look::font(1.2));
            button->setMinimumHeight(48);
            button->setFocusPolicy(Qt::TabFocus);
            if (isAnswered && (isAnswer || isChoice)) {
                QPalette palette = button->palette();
                palette.setColor(QPalette::ButtonText, Look::color(isAnswer ? Look::Right : Look::Wrong, palette));
                button->setPalette(palette);
                button->setText((isAnswer ? "✓   " : "✗   ") + options[option].toString());
            } else {
                button->setEnabled(!isAnswered);
            }
            // The marked ones stay in color, so they stay enabled; a second answer does nothing.
            connect(button, &QPushButton::clicked, this, [this, option] {
                if (!m_drill["isAnswered"].toBool()) act("drill.answer", {{"number", option}});
            });
            grid->addWidget(button, option / 2, option % 2);
            grid->setColumnStretch(option % 2, 1);
        }
        column->addLayout(grid);
    }

    // Keeps its place, so that answering moves nothing.
    auto *answer = new QVBoxLayout;
    QString said = m_drill["spoken"].toString();
    if (!said.isEmpty()) said = m_core.text("listening.sandhiTemplate", {{"spoken", said}});
    const QString meaning = m_core.localized(m_core.card(m_drill["card"].toString())["meaning"])["text"].toString();
    QLabel *hanzi = Look::centered(Look::label(m_drill["hanzi"].toString()));
    hanzi->setFont(Look::hanziFont(3.4));
    for (QLabel *label : {
             hanzi, Look::colored(Look::centered(Look::label(m_drill["pinyin"].toString(), 1.3)), Look::Pinyin),
             Look::centered(Look::label(meaning, 1.3, QFont::DemiBold)), Look::centered(Look::quiet(Look::label(said))),
         }) {
        QSizePolicy policy = label->sizePolicy();
        policy.setRetainSizeWhenHidden(true);
        label->setSizePolicy(policy);
        answer->addWidget(label);
        label->setVisible(isAnswered);
    }
    column->addLayout(answer);
    column->addStretch();

    const bool wasRight = m_drill["wasRight"].toBool();
    auto *footer = new QHBoxLayout;
    QLabel *result = Look::label(isAnswered ? m_core.text(wasRight ? "listening.correct" : "listening.wrong") : QString(),
                                 1.3, QFont::DemiBold);
    footer->addWidget(Look::colored(result, wasRight ? Look::Right : Look::Wrong), 1);
    QPushButton *next = Look::mainButton(m_core.text(m_drill["isLast"].toBool() ? "listening.finish" : "listening.next"));
    next->setMinimumWidth(140);
    next->setEnabled(isAnswered);
    connect(next, &QPushButton::clicked, this, [this] { act("drill.next"); });
    footer->addWidget(next);
    column->addLayout(footer);
}

void ListenPage::showSummary(QBoxLayout *column) {
    const QJsonArray missed = m_drill["missed"].toArray();
    column->addStretch();
    column->addWidget(Look::centered(Look::quiet(Look::label(m_core.text("listening.summaryEyebrow")))));
    column->addWidget(Look::centered(Look::label(m_core.text("listening.summaryTitleTemplate", {
        {"index", QString::number(m_drill["score"].toInt())}, {"total", QString::number(m_drill["total"].toInt())},
    }), 2, QFont::DemiBold)));
    column->addWidget(Look::centered(
        Look::label(m_core.text(missed.isEmpty() ? "listening.summaryPerfect" : "listening.summaryReview"), 1.1)
    ));
    auto *grid = new QGridLayout;
    grid->setColumnStretch(3, 1);
    for (int row = 0; row < missed.size(); ++row) {
        const QString hanzi = missed[row][0].toString();
        auto *speak = new QToolButton;
        speak->setAutoRaise(true);
        speak->setIcon(Look::icon("audio-volume-high"));
        speak->setText(m_core.text("listening.play"));
        speak->setAccessibleName(m_core.text("listening.play") + ": " + hanzi);
        connect(speak, &QToolButton::clicked, this, [this, pinyin = missed[row][1].toString()] { m_speech.say(pinyin); });
        QLabel *word = Look::label(hanzi);
        word->setFont(Look::hanziFont(1.7));
        word->setWordWrap(false);
        QLabel *pinyin = Look::colored(Look::label(missed[row][1].toString()), Look::Pinyin);
        pinyin->setWordWrap(false);
        grid->addWidget(speak, row, 0);
        grid->addWidget(word, row, 1);
        grid->addWidget(pinyin, row, 2);
        grid->addWidget(Look::label(missed[row][2].toString()), row, 3);
    }
    column->addLayout(grid);
    QPushButton *again = Look::mainButton(m_core.text("listening.again"));
    connect(again, &QPushButton::clicked, this, &ListenPage::start);
    column->addWidget(again, 0, Qt::AlignHCenter);
    column->addStretch();
}
