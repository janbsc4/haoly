#include <QBoxLayout>
#include <QComboBox>
#include <QFrame>
#include <QLabel>
#include <QLineEdit>
#include <QMenu>
#include <QMessageBox>
#include <QProgressBar>
#include <QPushButton>
#include <QScrollArea>
#include <QScrollBar>
#include <QSettings>
#include <QTimer>
#include <QToolButton>

#include "hanzi.h"
#include "look.h"
#include "pages.h"

ChatPage::ChatPage(Core &core, Speech &speech, Navigator &navigator)
    : m_core(core), m_speech(speech), m_navigator(navigator), m_remaining(Look::quiet(Look::label(QString()))),
      m_menu(new QToolButton), m_transcript(new QScrollArea), m_draft(new QLineEdit),
      m_send(Look::mainButton(core.text("chat.send"))), m_composer(new QWidget) {
    auto *layout = new QVBoxLayout(this);
    auto *header = new QHBoxLayout;
    auto *names = new QVBoxLayout;
    names->addWidget(Look::label(core.text("chat.title"), 1.3, QFont::DemiBold));
    names->addWidget(Look::quiet(Look::label(core.text("chat.subtitle"))));
    header->addLayout(names, 1);
    m_remaining->setWordWrap(false);
    header->addWidget(m_remaining);
    m_menu->setIcon(Look::icon("application-menu", "open-menu-symbolic"));
    m_menu->setPopupMode(QToolButton::InstantPopup);
    m_menu->setAutoRaise(true);
    // Shown only where the desktop has no icon for it.
    m_menu->setText(core.text("chat.settings"));
    m_menu->setToolTip(m_menu->text());
    m_menu->setMenu(new QMenu(m_menu));
    header->addWidget(m_menu);
    layout->addLayout(header);

    m_transcript->setWidgetResizable(true);
    m_transcript->setFrameShape(QFrame::NoFrame);
    m_transcript->setHorizontalScrollBarPolicy(Qt::ScrollBarAlwaysOff);
    layout->addWidget(m_transcript, 1);

    auto *composer = new QHBoxLayout(m_composer);
    composer->setContentsMargins(0, 0, 0, 0);
    m_draft->setPlaceholderText(core.text("chat.placeholder"));
    m_draft->setAccessibleName(core.text("chat.input"));
    m_draft->setMaxLength(1500);
    m_draft->setFont(Look::font(1.2));
    composer->addWidget(m_draft, 1);
    composer->addWidget(m_send);
    layout->addWidget(m_composer);

    const auto sendDraft = [this] {
        const QString message = m_draft->text().trimmed();
        if (message.isEmpty() || m_chat["isBusy"].toBool()) return;
        m_draft->clear();
        send("chat.send", message);
    };
    connect(m_draft, &QLineEdit::returnPressed, this, sendDraft);
    connect(m_send, &QPushButton::clicked, this, sendDraft);
}

void ChatPage::send(const char *command, const QString &message) {
    m_core.request(command, {{"message", message}}, this, [this, message](const QJsonObject &reply) {
        if (reply["done"].toBool()) {
            // Not from m_chat, which stays behind while another page is showing.
            const QString pinyin = reply["pinyin"].toString();
            if (QSettings().value("chatAutoplay").toBool() && !pinyin.isEmpty()) m_speech.say(pinyin);
        } else if (m_draft->text().isEmpty()) {
            // They get their message back.
            m_draft->setText(message);
        }
        if (isVisible()) m_draft->setFocus();
    });
}

void ChatPage::ask(const QString &word) {
    refresh();
    m_isAsking = true;
    const QString question = m_core.both("¿Cómo se usa «%1»?", "How do I use “%1”?").arg(word);
    m_draft->setText(m_draft->text().isEmpty() ? question : m_draft->text() + ' ' + word);
    refresh();
    m_draft->setFocus();
}

void ChatPage::refresh() {
    const QJsonObject chat = m_core.ask("chat");
    if (!m_chat.isEmpty() && chat["conversation"] != m_chat["conversation"]) {
        // What someone else was writing.
        m_draft->clear();
        m_isAsking = false;
    }
    const bool hasTurns = !chat["turns"].toArray().isEmpty();
    m_composer->setVisible(chat["isAvailable"].toBool() && (hasTurns || m_isAsking));
    m_composer->setEnabled(!chat["isOutOfMessages"].toBool());
    m_send->setEnabled(!chat["isBusy"].toBool());
    if (chat == m_chat) return;
    m_chat = chat;

    m_remaining->clear();
    if (chat["remaining"].isDouble()) {
        m_remaining->setText(
            QString::number(chat["remaining"].toInt()) + ' '
            + m_core.text(chat["isGuest"].toBool() ? "chat.guestRemaining" : "chat.remaining")
        );
    }

    QMenu *menu = m_menu->menu();
    menu->clear();
    QAction *autoplay = menu->addAction(m_core.text("chat.autoplay"));
    autoplay->setCheckable(true);
    autoplay->setChecked(QSettings().value("chatAutoplay").toBool());
    connect(autoplay, &QAction::toggled, this, [](bool isOn) { QSettings().setValue("chatAutoplay", isOn); });
    if (const QJsonArray practiced = chat["practiced"].toArray(); !practiced.isEmpty()) {
        QMenu *recap = menu->addMenu(m_core.text("chat.recap"));
        for (const QJsonValue id : practiced) {
            const QJsonObject word = m_core.card(id.toString())["word"].toObject();
            const QString title = word["hanzi"]["text"].toString() + "  " + word["pinyin"]["text"].toString();
            connect(recap->addAction(title), &QAction::triggered, this, [this, id = id.toString()] {
                m_core.act("review", {{"id", id}});
                m_navigator.open(m_core.session()["view"].toString());
            });
        }
    }
    if (hasTurns) {
        menu->addSeparator();
        QAction *clear = menu->addAction(Look::icon("edit-clear-history", "edit-delete"), m_core.text("chat.newChat") + "…");
        clear->setEnabled(!chat["isBusy"].toBool());
        connect(clear, &QAction::triggered, this, [this] {
            QMessageBox question(QMessageBox::Question, m_core.text("chat.newChat"),
                                 m_core.both("¿Borrar esta conversación?", "Delete this conversation?"),
                                 QMessageBox::NoButton, this);
            question.addButton(m_core.text("chat.clear"), QMessageBox::DestructiveRole);
            QPushButton *keep = question.addButton(m_core.text("chat.cancel"), QMessageBox::RejectRole);
            question.exec();
            if (question.clickedButton() == keep) return;
            m_core.ask("chat.clear");
            refresh();
        });
    }

    auto *inside = new QWidget;
    inside->setBackgroundRole(QPalette::Window);
    m_turns = Look::column(inside, 680);
    if (!chat["isAvailable"].toBool()) {
        m_turns->addStretch();
        m_turns->addWidget(Look::centered(Look::label(m_core.text("chat.unavailable"), 1.2)));
    } else {
        if (!hasTurns) showWelcome(m_turns);
        for (const QJsonValue turn : chat["turns"].toArray()) showTurn(m_turns, turn.toObject());
        if (chat["pending"].isString()) addBubble(m_turns, Look::label(chat["pending"].toString(), 1.2), true);
        if (chat["isBusy"].toBool()) {
            auto *thinking = new QHBoxLayout;
            auto *busy = new QProgressBar;
            busy->setRange(0, 0);
            busy->setMaximumWidth(80);
            thinking->addWidget(busy);
            thinking->addWidget(Look::quiet(Look::label(m_core.text("chat.thinking"))), 1);
            m_turns->addLayout(thinking);
        }
        showProblem(m_turns);
    }
    m_turns->addStretch();
    m_transcript->setWidget(inside);
    // Once it is laid out, show what was said last.
    if (hasTurns) {
        QTimer::singleShot(0, this, [this] {
            m_transcript->verticalScrollBar()->setValue(m_transcript->verticalScrollBar()->maximum());
        });
    }
}

void ChatPage::showWelcome(QBoxLayout *column) {
    column->addStretch();
    column->addWidget(Look::centered(Look::label(m_core.text("chat.welcome"), 2, QFont::DemiBold)));
    column->addWidget(Look::centered(Look::label(m_core.text("chat.intro"))));

    auto *topics = new QComboBox;
    topics->addItem(m_core.text("chat.anyTopic"), "");
    const QJsonArray studied = m_chat["topics"].toArray();
    for (const QJsonValue topic : m_core.copy("filters.topics").toArray()) {
        if (studied.contains(topic["id"])) topics->addItem(topic["label"].toString(), topic["id"].toString());
    }
    topics->setCurrentIndex(qMax(0, topics->findData(m_chat["topic"].toString())));
    connect(topics, &QComboBox::activated, this, [this, topics] {
        m_chat = m_core.ask("chat.topic", {{"topic", topics->currentData().toString()}});
    });
    auto *label = new QLabel(m_core.text("chat.topic"));
    label->setBuddy(topics);
    auto *row = new QHBoxLayout;
    row->addStretch();
    row->addWidget(label);
    row->addWidget(topics);
    row->addStretch();
    column->addLayout(row);

    QPushButton *start = Look::mainButton(m_core.text("chat.start"));
    start->setEnabled(!m_chat["isBusy"].toBool() && !m_chat["isOutOfMessages"].toBool());
    connect(start, &QPushButton::clicked, this, [this] { send("chat.start", {}); });
    column->addWidget(start, 0, Qt::AlignHCenter);

    QStringList notes;
    if (m_chat["isGuest"].toBool()) notes += m_core.text("chat.guestIntro");
    if (m_core.state()["mastered"].toInt() + m_core.state()["learning"].toInt() == 0) {
        notes += m_core.text("chat.emptyProgress");
    }
    notes += m_core.both(
        "Tus mensajes y el material de aprendizaje seleccionado se envían a nuestro proveedor de IA. El historial se guarda en este equipo. La IA puede equivocarse; el chat no cambia el progreso de tus tarjetas.",
        "Your messages and selected learning material are sent to our AI provider. History stays on this computer. AI corrections can be wrong; chat does not change your card progress."
    );
    column->addWidget(Look::centered(Look::quiet(Look::label(notes.join("\n\n")))));
}

void ChatPage::addBubble(QBoxLayout *column, QWidget *content, bool isLearner) {
    auto *bubble = new QFrame;
    bubble->setFrameStyle(QFrame::StyledPanel | QFrame::Raised);
    bubble->setAutoFillBackground(true);
    bubble->setBackgroundRole(isLearner ? QPalette::AlternateBase : QPalette::Base);
    auto *inside = new QVBoxLayout(bubble);
    inside->addWidget(content);
    auto *row = new QHBoxLayout;
    if (isLearner) row->addStretch(1);
    row->addWidget(bubble, 5);
    if (!isLearner) row->addStretch(1);
    column->addLayout(row);
}

void ChatPage::showTurn(QBoxLayout *column, const QJsonObject &turn) {
    const auto makeToggle = [](const QString &text, QWidget *shown) {
        auto *button = new QToolButton;
        button->setText(text);
        button->setCheckable(true);
        shown->hide();
        connect(button, &QToolButton::toggled, shown, &QWidget::setVisible);
        return button;
    };

    if (turn["user"].isString()) {
        auto *content = new QWidget;
        auto *said = new QVBoxLayout(content);
        said->setContentsMargins(0, 0, 0, 0);
        said->addWidget(Look::label(turn["user"].toString(), 1.2));
        if (const QString level = turn["level"].toString(); !level.isEmpty()) {
            QString assessment = turn["assessment"].toString();
            const QString better = turn["line"]["naturalness"]["betterChinese"].toString();
            if (!better.isEmpty()) assessment += "\n\n" + m_core.text("chat.betterSentence") + ": " + better;
            QLabel *why = Look::label(assessment);
            said->addWidget(makeToggle((level == "natural" ? "✓ " : "") + m_core.text("chat.naturalnessLevels." + level), why));
            said->addWidget(why);
        }
        addBubble(column, content, true);
    }

    if (turn["explanation"].isString()) return addBubble(column, Look::label(turn["explanation"].toString(), 1.1), false);
    const QJsonObject line = turn["line"].toObject();
    const QString chinese = line["chinese"].toString();
    const auto text = [&line](const char *name) {
        return QJsonObject{{"text", line[QLatin1String(name)]}};
    };
    const QJsonObject words = {{"hanzi", text("chinese")}, {"pinyin", text("pinyin")}, {"readings", turn["readings"]}};

    auto *content = new QWidget;
    auto *reply = new QVBoxLayout(content);
    reply->setContentsMargins(0, 0, 0, 0);
    auto *plain = new Hanzi(words, 1.9, false);
    auto *annotated = new QWidget;
    auto *annotation = new QVBoxLayout(annotated);
    annotation->setContentsMargins(0, 0, 0, 0);
    annotation->addWidget(new Hanzi(words, 1.9, true));
    if (Hanzi::needsPinyinLine(words)) {
        annotation->addWidget(Look::colored(Look::label(line["pinyin"].toString()), Look::Pinyin));
    }
    reply->addWidget(plain);
    reply->addWidget(annotated);
    if (const QString feedback = line["feedback"].toString(); !feedback.isEmpty() && !turn["level"].isString()) {
        reply->addWidget(Look::label(m_core.text("chat.correction"), 1, QFont::DemiBold));
        reply->addWidget(Look::label(feedback));
    }

    auto *aids = new QHBoxLayout;
    auto *listen = new QToolButton;
    listen->setIcon(Look::icon("audio-volume-high"));
    listen->setEnabled(!m_speech.isMuted());
    listen->setToolTip(m_core.text(m_speech.isMuted() ? "chat.speechMuted" : "chat.listen"));
    listen->setText(m_core.text("chat.listen"));
    connect(listen, &QToolButton::clicked, this, [this, pinyin = line["pinyin"].toString()] { m_speech.say(pinyin); });
    aids->addWidget(listen);
    QToolButton *pinyin = makeToggle("Pinyin", annotated);
    connect(pinyin, &QToolButton::toggled, plain, &QWidget::setHidden);
    aids->addWidget(pinyin);
    QLabel *meaning = Look::quiet(Look::label(line["meaning"].toString()));
    aids->addWidget(makeToggle(m_core.text("chat.meaning"), meaning));
    QLabel *hint = Look::quiet(Look::label(line["hint"].toString()));
    aids->addWidget(makeToggle(m_core.text("chat.hintShort"), hint));
    aids->addStretch();
    reply->addLayout(aids);
    reply->addWidget(meaning);
    reply->addWidget(hint);
    addBubble(column, content, false);
}

void ChatPage::showProblem(QBoxLayout *column) {
    const bool isOut = m_chat["isOutOfMessages"].toBool();
    QString problem = m_chat["failure"].toString();
    if (problem.isEmpty() && isOut) problem = m_core.text("chat.guestExhausted");
    if (problem.isEmpty()) return;
    QLabel *label = Look::centered(Look::label(problem));
    column->addWidget(label);
    if (m_chat["needsSignIn"].toBool()) {
        QPushButton *signIn = Look::mainButton(m_core.text("chat.signIn"));
        connect(signIn, &QPushButton::clicked, this, [this] { m_navigator.signIn(); });
        column->addWidget(signIn, 0, Qt::AlignHCenter);
    } else if (m_chat["needsVerification"].toBool()) {
        auto *resend = new QPushButton(m_core.text("chat.resendVerification"));
        connect(resend, &QPushButton::clicked, label, [this, label] {
            m_core.request("sendVerification", {}, label, [this, label](const QJsonObject &reply) {
                label->setText(m_core.text(reply["done"].toBool() ? "chat.verificationSent" : "chat.verificationFailed"));
            });
        });
        column->addWidget(resend, 0, Qt::AlignHCenter);
    }
}
