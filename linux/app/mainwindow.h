#pragma once
#include <QMainWindow>

#include "core.h"
#include "pages.h"
#include "speech.h"

class QComboBox;
class QStackedWidget;
class QToolBar;
class QToolButton;
class QTreeWidget;

class MainWindow : public QMainWindow, public Navigator {
    Q_OBJECT

public:
    MainWindow(Core &core, Speech &speech);

    void open(const QString &screen) override;
    void signIn() override;
    bool openPack(const QString &id) override;
    // Says that a newer version opens next time.
    void showUpdate(const QString &version);
    // Saves a picture of every screen, to look at after a change.
    void tour(const QString &folder);

signals:
    // Every word in the window has to change, so it is replaced by a new one.
    void languageChosen(const QString &locale);

protected:
    void changeEvent(QEvent *event) override;
    void closeEvent(QCloseEvent *event) override;

private:
    void makeActions();
    void makeToolBar();
    void makeMenu(QToolBar *bar);
    void refresh();
    void applyFilter();
    void choose(const QString &choice);
    void celebrateMastery();
    void speakCard();
    void showSettings();
    void showHelp();
    void showAbout();
    bool isStudying() const;
    // The card's Chinese, unless saying it would give the answer away.
    QString chineseOnShow(const char *writing = "hanzi") const;

    Core &m_core;
    Speech &m_speech;
    QString m_screen;

    QTreeWidget *m_sidebar;
    QStackedWidget *m_pages;
    StudyPage *m_study;
    PacksPage *m_packs;
    ListenPage *m_listen;
    ChatPage *m_chat;
    StatsPage *m_stats;

    QLineEdit *m_search;
    QComboBox *m_topic;
    QComboBox *m_kind;
    // What belongs to finding cards, in the toolbar.
    QList<QAction *> m_filters;

    QAction *m_undo, *m_redo, *m_find, *m_copy;
    QAction *m_reveal, *m_skip, *m_missed, *m_primary, *m_secondary;
    QAction *m_favorite, *m_speak, *m_ask, *m_restart;
    // The card's number and pack, only to be read.
    QAction *m_reference;
    QToolButton *m_cardMenu;
    QAction *m_pinyin, *m_mute;
    QList<QAction *> m_go;
};
