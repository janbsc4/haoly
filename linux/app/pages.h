#pragma once
#include <QJsonObject>
#include <QPointer>
#include <QWidget>

#include "core.h"
#include "speech.h"

class QBoxLayout;
class QLabel;
class QLineEdit;
class QListWidget;
class QPushButton;
class QScrollArea;
class QTabBar;
class QToolButton;

// What the pages ask of the window they are in.
class Navigator {
public:
    virtual ~Navigator() = default;
    // A study view, "packs", "listen", "chat" or "stats".
    virtual void open(const QString &screen) = 0;
    virtual void signIn() = 0;
    // Asks first. Returns whether it was opened.
    virtual bool openPack(const QString &id) = 0;
};

// The card, the answers below it, and what takes their place at the end of a session.
class StudyPage : public QWidget {
    Q_OBJECT

public:
    StudyPage(Core &core, Speech &speech, Navigator &navigator);
    void refresh();

    // The words for an answer, on a button or in a menu, which depend on the card.
    static QString title(const Core &core, const QString &choice);

    // The sheet that the card is on, or nullptr without one.
    QWidget *sheet() const { return m_sheet; }

signals:
    void revealed();
    void chosen(const QString &choice);

private:
    void showCard(const QJsonObject &session);
    void showEnd(const QJsonObject &session);
    void showFront(QBoxLayout *column, const QJsonObject &card, const QJsonObject &session);
    void showBack(QBoxLayout *column, const QJsonObject &card, const QJsonObject &session);
    QPushButton *button(const QString &text, const QString &key, bool isMain, void (StudyPage::*pressed)());
    QPushButton *answer(const QString &choice, const QString &key, bool isMain);

    Core &m_core;
    Speech &m_speech;
    Navigator &m_navigator;
    // What is on screen, to leave it alone when nothing about it changed.
    QJsonObject m_shown;
    QBoxLayout *m_layout;
    QPointer<QWidget> m_sheet;
};

// Every pack as an envelope, and the chosen one in words.
class PacksPage : public QWidget {
    Q_OBJECT

public:
    PacksPage(Core &core, Navigator &navigator);
    void refresh();

private:
    void showSelected();

    Core &m_core;
    Navigator &m_navigator;
    QJsonArray m_openPacks;
    QListWidget *m_list;
    QLabel *m_title;
    QLabel *m_description;
    QPushButton *m_open;
};

// Hear a word, then say which tones, pinyin or meaning it had.
class ListenPage : public QWidget {
    Q_OBJECT

public:
    ListenPage(Core &core, Speech &speech, Navigator &navigator);
    // Starts a round if none is on screen.
    void begin();

protected:
    void keyPressEvent(QKeyEvent *event) override;
    void changeEvent(QEvent *event) override;

private:
    void start();
    void play(bool slowly = false);
    void act(const char *command, const QJsonObject &arguments = {});
    void render();
    void showQuestion(QBoxLayout *column);
    void showSummary(QBoxLayout *column);

    Core &m_core;
    Speech &m_speech;
    Navigator &m_navigator;
    QJsonObject m_drill;
    QTabBar *m_kinds;
    QBoxLayout *m_body;
};

// Talking with Léi, using the words the learner studies.
class ChatPage : public QWidget {
    Q_OBJECT

public:
    ChatPage(Core &core, Speech &speech, Navigator &navigator);
    void refresh();
    // Writes a question about a word without sending it.
    void ask(const QString &word);

private:
    void showWelcome(QBoxLayout *column);
    void showTurn(QBoxLayout *column, const QJsonObject &turn);
    void showProblem(QBoxLayout *column);
    void addBubble(QBoxLayout *column, QWidget *content, bool isLearner);
    void send(const char *command, const QString &message);

    Core &m_core;
    Speech &m_speech;
    Navigator &m_navigator;
    QJsonObject m_chat;
    QLabel *m_remaining;
    QToolButton *m_menu;
    QScrollArea *m_transcript;
    QBoxLayout *m_turns = nullptr;
    QLineEdit *m_draft;
    QPushButton *m_send;
    QWidget *m_composer;
    bool m_isAsking = false;
};

// The learner's progress in graphs.
class StatsPage : public QWidget {
    Q_OBJECT

public:
    StatsPage(Core &core, Navigator &navigator);
    void refresh();

private:
    void showBoard(QBoxLayout *column, const QJsonObject &stats);
    QString headline(const QJsonObject &stats) const;

    Core &m_core;
    Navigator &m_navigator;
    // Until the learner picks one, the range that reaches back to their first cards.
    QString m_range;
    QBoxLayout *m_layout;
};
