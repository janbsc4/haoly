#include "mainwindow.h"

#include <QApplication>
#include <QClipboard>
#include <QCloseEvent>
#include <QComboBox>
#include <QDir>
#include <QHeaderView>
#include <QLabel>
#include <QLineEdit>
#include <QMenu>
#include <QMessageBox>
#include <QPushButton>
#include <QSettings>
#include <QSplitter>
#include <QStackedWidget>
#include <QStatusBar>
#include <QTextBrowser>
#include <QToolBar>
#include <QToolButton>
#include <QTreeWidget>
#include <QVBoxLayout>

#include "dialogs.h"
#include "look.h"
#include "mastery.h"

struct Screen {
    const char *id;
    const char *title;
    const char *icon;
    const char *alternative;
};
static constexpr Screen screens[] = {
    {"study", "views.study", "view-list-details", "accessories-dictionary"},
    {"mastered", "views.mastered", "checkmark", "emblem-default"},
    {"favorites", "views.favorites", "starred", "emblem-favorite"},
    {"packs", "packs.button", "folder", "folder"},
    {"listen", "listening.title", "audio-headphones", "audio-volume-high"},
    {"chat", nullptr, "dialog-messages", "user-available"},
    {"stats", "stats.title", "office-chart-line", "utilities-system-monitor"},
};

static QString title(const Core &core, const Screen &screen) { return screen.title ? core.text(screen.title) : "Léi"; }

MainWindow::MainWindow(Core &core, Speech &speech)
    : m_core(core), m_speech(speech), m_sidebar(new QTreeWidget), m_pages(new QStackedWidget),
      m_study(new StudyPage(core, speech, *this)), m_packs(new PacksPage(core, *this)),
      m_listen(new ListenPage(core, speech, *this)), m_chat(new ChatPage(core, speech, *this)),
      m_stats(new StatsPage(core, *this)) {
    setAttribute(Qt::WA_DeleteOnClose);

    m_sidebar->setColumnCount(2);
    m_sidebar->setHeaderHidden(true);
    m_sidebar->setRootIsDecorated(false);
    m_sidebar->setIndentation(0);
    m_sidebar->setIconSize(QSize(22, 22));
    m_sidebar->header()->setStretchLastSection(false);
    m_sidebar->header()->setSectionResizeMode(0, QHeaderView::Stretch);
    m_sidebar->header()->setSectionResizeMode(1, QHeaderView::ResizeToContents);
    m_sidebar->setItemDelegate(new Look::SelectionDelegate(m_sidebar));
    m_sidebar->setAccessibleName(core.both("Secciones", "Sections"));
    for (const Screen &screen : screens) {
        auto *item = new QTreeWidgetItem(m_sidebar, {title(core, screen)});
        item->setIcon(0, Look::icon(screen.icon, screen.alternative));
        item->setData(0, Qt::UserRole, screen.id);
        item->setTextAlignment(1, Qt::AlignRight | Qt::AlignVCenter);
        item->setSizeHint(0, QSize(0, fontMetrics().height() * 2));
    }
    connect(m_sidebar, &QTreeWidget::currentItemChanged, this, [this](QTreeWidgetItem *item) {
        if (item) open(item->data(0, Qt::UserRole).toString());
    });

    for (QWidget *page : std::initializer_list<QWidget *>{m_study, m_packs, m_listen, m_chat, m_stats}) m_pages->addWidget(page);
    auto *splitter = new QSplitter;
    splitter->addWidget(m_sidebar);
    splitter->addWidget(m_pages);
    splitter->setStretchFactor(1, 1);
    splitter->setSizes({210, 900});
    splitter->setCollapsible(1, false);
    setCentralWidget(splitter);

    makeActions();
    makeToolBar();

    connect(m_study, &StudyPage::revealed, m_reveal, &QAction::trigger);
    connect(m_study, &StudyPage::chosen, this, &MainWindow::choose);
    connect(&core, &Core::changed, this, &MainWindow::refresh);

    setMinimumSize(760, 520);
    resize(1080, 760);
    const QSettings settings;
    restoreGeometry(settings.value("geometry").toByteArray());
    // Back to the last study view, unless it has nothing to show.
    const QString last = settings.value("view", "study").toString();
    open(core.state()["counts"][last].toInt() > 0 ? last : "study");
}

// MARK: What can be done

void MainWindow::makeActions() {
    const auto make = [this](const QString &text, const QIcon &icon, const QKeySequence &key, auto done) {
        auto *action = new QAction(icon, text, this);
        action->setShortcut(key);
        connect(action, &QAction::triggered, this, done);
        return action;
    };
    const auto act = [this](const char *command) { return [this, command] { m_core.act(command); }; };
    const auto answer = [this](const char *choice) { return [this, choice] { choose(choice); }; };

    m_undo = make(m_core.both("Deshacer", "Undo"), Look::icon("edit-undo"), QKeySequence::Undo, act("undo"));
    m_redo = make(m_core.both("Rehacer", "Redo"), Look::icon("edit-redo"), QKeySequence::Redo, act("redo"));
    m_copy = make(m_core.both("Copiar el chino", "Copy the Chinese"), Look::icon("edit-copy"), QKeySequence::Copy,
                  [this] { QApplication::clipboard()->setText(chineseOnShow()); });
    m_find = make(m_core.text("search.trigger"), Look::icon("edit-find"), QKeySequence::Find, [this] {
        if (!isStudying()) open("study");
        m_search->setFocus();
        m_search->selectAll();
    });

    // Fields keep these keys for themselves while someone writes in them.
    m_reveal = make(m_core.text("reveal"), {}, Qt::Key_Space, [this] {
        m_core.act("reveal");
        // Reading a concept aloud would say its question.
        if (m_core.card(m_core.session()["card"].toString())["kind"].toString() != "concepto") speakCard();
    });
    m_primary = make(m_core.text("decisions.recalled"), {}, Qt::Key_Space, answer("primary"));
    m_missed = make(m_core.text("decisions.missed"), {}, Qt::Key_1, answer("missed"));
    m_secondary = make(m_core.text("decisions.alreadyKnown"), {}, Qt::Key_2, answer("secondary"));
    m_skip = make(m_core.text("skip"), Look::icon("go-next-skip", "go-next"), Qt::Key_3, act("skip"));
    m_favorite = make(m_core.text("favoriteAdd"), Look::icon("non-starred", "bookmark-new"), Qt::CTRL | Qt::Key_D, act("favorite"));
    m_speak = make(m_core.text("speak"), Look::icon("media-playback-start"), Qt::CTRL | Qt::Key_L, [this] { speakCard(); });
    m_ask = make(m_core.both("Preguntar a Léi", "Ask Léi About It"), Look::icon("dialog-messages", "help-contents"),
                 Qt::CTRL | Qt::Key_K, [this] {
        const QString chinese = chineseOnShow();
        open("chat");
        m_chat->ask(chinese);
    });
    m_restart = make(m_core.text("summary.restarts.study"), Look::icon("view-refresh"), QKeySequence::Refresh, act("restart"));

    m_reference = new QAction(this);
    m_reference->setEnabled(false);

    m_pinyin = make(m_core.text("promptPinyin"), {}, Qt::CTRL | Qt::Key_P, [] {});
    m_pinyin->setCheckable(true);
    m_pinyin->setChecked(QSettings().value("promptPinyin", true).toBool());
    connect(m_pinyin, &QAction::toggled, this, [this](bool isShown) {
        QSettings().setValue("promptPinyin", isShown);
        refresh();
    });
    m_mute = make(m_core.text("voice.mute"), {}, Qt::CTRL | Qt::Key_M, [this](bool isMuted) {
        m_speech.setMuted(isMuted);
        refresh();
    });
    m_mute->setCheckable(true);

    int number = 0;
    for (const Screen &screen : screens) {
        m_go += make(title(m_core, screen), Look::icon(screen.icon, screen.alternative),
                     QKeySequence(Qt::CTRL | Qt::Key(Qt::Key_1 + number++)), [this, id = screen.id] { open(id); });
    }
}

void MainWindow::makeMenu(QToolBar *bar) {
    const auto text = [this](const char *es, const char *en) { return m_core.both(es, en); };
    auto *button = new QToolButton;
    button->setIcon(Look::icon("application-menu", "open-menu-symbolic"));
    button->setText(text("Menú", "Menu"));
    button->setToolTip(button->text() + " (F10)");
    button->setPopupMode(QToolButton::InstantPopup);
    button->setFocusPolicy(Qt::TabFocus);
    auto *menu = new QMenu(button);
    button->setMenu(menu);
    bar->addWidget(button);
    auto *open = new QAction(this);
    open->setShortcut(Qt::Key_F10);
    connect(open, &QAction::triggered, button, &QToolButton::showMenu);
    addAction(open);

    QMenu *edit = menu->addMenu(text("&Editar", "&Edit"));
    edit->addActions({m_undo, m_redo, m_copy, m_find});

    QMenu *card = menu->addMenu(text("&Tarjeta", "&Card"));
    card->addActions({m_reveal, m_primary, m_missed, m_secondary, m_skip});
    card->addSeparator();
    card->addActions({m_speak, m_favorite, m_ask});
    card->addSeparator();
    card->addAction(m_restart);

    QMenu *view = menu->addMenu(text("&Ver", "&View"));
    view->addActions(m_go);
    view->addSeparator();
    view->addActions({m_pinyin, m_mute});

    menu->addSeparator();
    QAction *settings = menu->addAction(Look::icon("configure", "preferences-system"), text("&Preferencias…", "&Settings…"),
                                        this, &MainWindow::showSettings);
    settings->setShortcuts(QKeySequence::Preferences);
    settings->setMenuRole(QAction::PreferencesRole);
    menu->addAction(Look::icon("help-contents"), m_core.text("help.title"), QKeySequence::HelpContents, this, &MainWindow::showHelp);
    menu->addAction(QApplication::windowIcon(), text("&Acerca de Haoly", "&About Haoly"), this, &MainWindow::showAbout);
    menu->addSeparator();
    menu->addAction(Look::icon("application-exit"), text("&Salir", "&Quit"), QKeySequence(Qt::CTRL | Qt::Key_Q), this, &QWidget::close);

    // Shortcuts only work from a menu bar or from the window itself.
    for (const QMenu *each : {menu, edit, card, view}) {
        for (QAction *action : each->actions()) {
            if (!action->shortcut().isEmpty()) addAction(action);
        }
    }
}

void MainWindow::makeToolBar() {
    QToolBar *bar = addToolBar(m_core.both("Barra de herramientas", "Toolbar"));
    bar->setMovable(false);
    // A right click would offer to hide it, and the only menu with it.
    setContextMenuPolicy(Qt::PreventContextMenu);
    // First, because a narrow window leaves out the last ones.
    makeMenu(bar);
    bar->addActions({m_undo, m_speak, m_favorite});
    m_cardMenu = new QToolButton;
    m_cardMenu->setIcon(Look::icon("view-more-horizontal-symbolic", "overflow-menu"));
    m_cardMenu->setText(m_core.text("cardMenu"));
    m_cardMenu->setToolTip(m_cardMenu->text());
    m_cardMenu->setPopupMode(QToolButton::InstantPopup);
    m_cardMenu->setFocusPolicy(Qt::TabFocus);
    auto *menu = new QMenu(m_cardMenu);
    menu->addActions({m_reference, m_secondary, m_skip});
    m_cardMenu->setMenu(menu);
    bar->addWidget(m_cardMenu);
    bar->addAction(m_mute);
    auto *space = new QWidget;
    space->setSizePolicy(QSizePolicy::Expanding, QSizePolicy::Preferred);
    bar->addWidget(space);

    m_topic = new QComboBox;
    m_topic->addItem(m_core.text("filters.allTopics"));
    for (const QJsonValue topic : m_core.copy("filters.topics").toArray()) {
        m_topic->addItem(topic["label"].toString(), topic["id"].toString());
    }
    m_topic->setAccessibleName(m_core.text("filters.topic"));
    m_kind = new QComboBox;
    m_kind->addItem(m_core.text("filters.allKinds"));
    for (const char *kind : {"palabra", "frase", "concepto"}) {
        m_kind->addItem(m_core.text(QString("filters.kinds.") + kind), kind);
    }
    m_kind->setAccessibleName(m_core.text("filters.kind"));
    m_search = new QLineEdit;
    m_search->setPlaceholderText(m_core.text("search.placeholder"));
    m_search->setAccessibleName(m_core.text("search.trigger"));
    m_search->setClearButtonEnabled(true);
    m_search->setMaximumWidth(220);
    for (QWidget *filter : std::initializer_list<QWidget *>{m_topic, m_kind, m_search}) m_filters += bar->addWidget(filter);
    for (QComboBox *filter : {m_topic, m_kind}) {
        filter->setFocusPolicy(Qt::TabFocus);
        connect(filter, &QComboBox::activated, this, &MainWindow::applyFilter);
    }
    connect(m_search, &QLineEdit::textEdited, this, &MainWindow::applyFilter);
    // Back to the card with what was found.
    connect(m_search, &QLineEdit::returnPressed, m_study, qOverload<>(&QWidget::setFocus));
}

void MainWindow::applyFilter() {
    QJsonObject filter = {{"query", m_search->text()}};
    if (m_topic->currentIndex() > 0) filter["topic"] = m_topic->currentData().toString();
    if (m_kind->currentIndex() > 0) filter["kind"] = m_kind->currentData().toString();
    m_core.act("filter", filter);
}

void MainWindow::choose(const QString &choice) {
    if (choice == "primary" && m_core.session()["isAboutToMaster"].toBool()) celebrateMastery();
    m_core.act("choose", {{"choice", choice}});
}

// While the card is still there.
void MainWindow::celebrateMastery() {
    QWidget *sheet = m_study->sheet();
    if (!isStudying() || !sheet) return;
    m_speech.playFile(QApplication::applicationDirPath() + "/../share/haoly/content/mastered.wav");
    QPixmap card(sheet->size() * devicePixelRatioF());
    card.setDevicePixelRatio(devicePixelRatioF());
    card.fill(Qt::transparent);
    sheet->render(&card, {}, {}, QWidget::DrawChildren);
    QRect goal;
    for (int row = 0; row < m_sidebar->topLevelItemCount(); ++row) {
        const QTreeWidgetItem *item = m_sidebar->topLevelItem(row);
        // The row's icon. Nowhere while the sidebar is folded away.
        if (item->data(0, Qt::UserRole) != "mastered" || m_sidebar->visibleRegion().isEmpty()) continue;
        goal = m_sidebar->visualItemRect(item);
        goal.setWidth(goal.height());
        goal.moveTopLeft(m_sidebar->viewport()->mapTo(this, goal.topLeft()));
    }
    new MasteryMoment(this, card, QRect(sheet->mapTo(this, QPoint()), sheet->size()), goal);
}

QString MainWindow::chineseOnShow(const char *writing) const {
    const QJsonObject session = m_core.session();
    if (!isStudying() || !session["card"].isString()) return {};
    if (!session["isRevealed"].toBool() && session["direction"].toString() != "hanzi-meaning") return {};
    return m_core.card(session["card"].toString()).value("word")[QLatin1String(writing)]["text"].toString();
}

void MainWindow::speakCard() {
    if (const QString pinyin = chineseOnShow("pinyin"); !pinyin.isEmpty()) m_speech.say(pinyin);
}

// MARK: Moving around

bool MainWindow::isStudying() const { return m_pages->currentWidget() == m_study; }

void MainWindow::open(const QString &screen) {
    if (screen != m_screen) m_speech.stop();
    m_screen = screen;
    for (int row = 0; row < m_sidebar->topLevelItemCount(); ++row) {
        QTreeWidgetItem *item = m_sidebar->topLevelItem(row);
        const QSignalBlocker blocker(m_sidebar);
        if (item->data(0, Qt::UserRole) == screen) m_sidebar->setCurrentItem(item);
    }
    static const QHash<QString, int> others = {{"packs", 1}, {"listen", 2}, {"chat", 3}, {"stats", 4}};
    m_pages->setCurrentIndex(others.value(screen, 0));
    if (isStudying()) {
        m_core.act("view", {{"view", screen}});
    } else {
        refresh();
    }
    if (m_pages->currentWidget() == m_listen) m_listen->begin();
    // Not while the arrow keys move through the sidebar.
    if (!m_sidebar->hasFocus()) m_pages->currentWidget()->setFocus();
}

void MainWindow::refresh() {
    const QJsonObject &state = m_core.state();
    const QJsonObject session = m_core.session();
    const bool isStudying = this->isStudying();
    const bool hasCard = isStudying && session["card"].isString(), isRevealed = session["isRevealed"].toBool();

    m_study->setProperty("showsPinyin", m_pinyin->isChecked());
    if (isStudying) m_study->refresh();
    if (m_pages->currentWidget() == m_packs) m_packs->refresh();
    if (m_pages->currentWidget() == m_chat) m_chat->refresh();
    if (m_pages->currentWidget() == m_stats) m_stats->refresh();

    for (int row = 0; row < m_sidebar->topLevelItemCount(); ++row) {
        QTreeWidgetItem *item = m_sidebar->topLevelItem(row);
        const QJsonValue count = state["counts"][item->data(0, Qt::UserRole).toString()];
        if (count.isDouble()) item->setText(1, QString::number(count.toInt()));
    }

    // Undoing only makes sense where one sees what comes back.
    m_undo->setEnabled(isStudying && state["canUndo"].toBool());
    m_redo->setEnabled(isStudying && state["canRedo"].toBool());
    m_reveal->setEnabled(hasCard && !isRevealed);
    m_primary->setEnabled(hasCard && isRevealed);
    m_primary->setText(StudyPage::title(m_core, "primary"));
    // Saying that a card is known already needs no answer.
    m_secondary->setEnabled(hasCard && (isRevealed || !session["isMastered"].toBool()));
    m_secondary->setText(StudyPage::title(m_core, "secondary"));
    m_missed->setEnabled(hasCard && isRevealed && session["offersMissed"].toBool());
    m_skip->setEnabled(hasCard && session["offersSkip"].toBool());
    m_restart->setEnabled(isStudying);
    m_restart->setText(m_core.text("summary.restarts." + session["view"].toString()));
    m_cardMenu->setEnabled(hasCard);
    const QJsonObject card = m_core.card(session["card"].toString());
    const QString pack = m_core.localized(m_core.pack(card["packId"].toString())["title"]).toString();
    // An ampersand would mark a key.
    m_reference->setText((card["id"].toString() + " · " + pack).replace("&", "&&"));
    const bool isFavorite = session["isFavorite"].toBool();
    m_favorite->setEnabled(hasCard);
    m_favorite->setText(m_core.text(isFavorite ? "favoriteRemove" : "favoriteAdd"));
    m_favorite->setIcon(isFavorite ? Look::icon("starred", "emblem-favorite") : Look::icon("non-starred", "bookmark-new"));
    const bool hasChinese = !chineseOnShow().isEmpty();
    m_copy->setEnabled(hasChinese);
    m_ask->setEnabled(hasChinese);
    m_speak->setEnabled(hasChinese && !m_speech.isMuted());
    m_mute->setChecked(m_speech.isMuted());
    m_mute->setIcon(Look::icon(m_speech.isMuted() ? "audio-volume-muted" : "audio-volume-high"));

    for (QAction *filter : std::as_const(m_filters)) filter->setVisible(isStudying);
    if (m_search->text() != state["query"].toString()) m_search->setText(state["query"].toString());
    m_topic->setCurrentIndex(qMax(0, m_topic->findData(state["topic"].toString())));
    m_kind->setCurrentIndex(qMax(0, m_kind->findData(state["kind"].toString())));

    const QJsonObject account = m_core.account();
    if (account["email"].isString()) {
        statusBar()->showMessage(account["mustSignInAgain"].toBool()
            ? m_core.text("chat.auth") : m_core.text("account.sync." + account["sync"].toString()));
    } else {
        statusBar()->showMessage(m_core.text("account.sync.guest"));
    }
}

void MainWindow::showUpdate(const QString &version) {
    // Apart from what refresh() writes there.
    statusBar()->addPermanentWidget(new QLabel(
        m_core.both("La próxima vez se abrirá Haoly %1", "Haoly %1 opens next time").arg(version)
    ));
}

void MainWindow::changeEvent(QEvent *event) {
    QMainWindow::changeEvent(event);
    // Later, because Qt is still telling every widget.
    if (event->type() == QEvent::PaletteChange) QMetaObject::invokeMethod(this, &MainWindow::refresh, Qt::QueuedConnection);
    // Another device may have been used in the meantime.
    if (event->type() == QEvent::ActivationChange && isActiveWindow()) m_core.act("refresh");
}

void MainWindow::closeEvent(QCloseEvent *event) {
    QSettings settings;
    settings.setValue("geometry", saveGeometry());
    settings.setValue("view", m_core.session()["view"].toString());
    m_core.ask("quit");
    event->accept();
}

// MARK: Dialogs

void MainWindow::signIn() { SignInDialog(m_core, this).exec(); }

bool MainWindow::openPack(const QString &id) {
    const QJsonObject pack = m_core.pack(id);
    const auto words = [this, &pack](const char *name) { return m_core.localized(pack[QLatin1String(name)]).toString(); };
    QMessageBox question(this);
    question.setWindowTitle(words("title"));
    question.setText("<b>" + words("confirmTitle").toHtmlEscaped() + "</b>");
    question.setInformativeText(words("confirmBody"));
    question.setIconPixmap(Look::envelope(pack, m_core.content(), 72, false, devicePixelRatioF()));
    QPushButton *open = question.addButton(words("confirmOpen"), QMessageBox::AcceptRole);
    question.addButton(m_core.text("cancel"), QMessageBox::RejectRole);
    question.setDefaultButton(open);
    question.exec();
    if (question.clickedButton() != open) return false;
    m_core.act("openPack", {{"id", id}});
    statusBar()->showMessage(words("openedNotice"), 6000);
    return true;
}

void MainWindow::showSettings() {
    SettingsDialog dialog(m_core, m_speech, this);
    QString language;
    connect(&dialog, &SettingsDialog::languageChosen, &dialog, [&](const QString &locale) {
        language = locale;
        dialog.accept();
    });
    connect(&dialog, &SettingsDialog::pinyinToggled, m_pinyin, &QAction::setChecked);
    connect(&dialog, &SettingsDialog::signInWanted, this, [&] { SignInDialog(m_core, &dialog).exec(); });
    dialog.exec();
    if (!language.isEmpty() && language != m_core.locale()) emit languageChosen(language);
}

void MainWindow::showHelp() {
    QString html;
    const auto add = [&html](const QString &title, const QString &body) {
        html += "<h3>" + title.toHtmlEscaped() + "</h3><p>" + body.toHtmlEscaped() + "</p>";
    };
    for (const QJsonValue step : m_core.copy("help.steps").toArray()) add(step["title"].toString(), step["body"].toString());
    add(m_core.both("Con el teclado", "With the keyboard"), m_core.both(
        "Espacio muestra la respuesta y después dice que la sabías. 1: no la sabías. 2: mueve la tarjeta. 3: la salta. Ctrl+Z deshace la última respuesta.",
        "Space shows the answer, then says you got it. 1: you missed it. 2: moves the card. 3: skips it. Ctrl+Z takes back the last answer."
    ));
    html += "<hr><p>" + m_core.text("help.flow").toHtmlEscaped() + "</p><p>" + m_core.text("help.account").toHtmlEscaped() + "</p>";
    QDialog dialog(this);
    dialog.setWindowTitle(m_core.text("help.title"));
    dialog.resize(560, 600);
    auto *layout = new QVBoxLayout(&dialog);
    layout->setContentsMargins(0, 0, 0, 0);
    auto *text = new QTextBrowser;
    text->setFrameShape(QFrame::NoFrame);
    text->document()->setDocumentMargin(20);
    text->setHtml(html);
    layout->addWidget(text);
    dialog.exec();
}

void MainWindow::showAbout() {
    QMessageBox::about(this, m_core.both("Acerca de Haoly", "About Haoly"),
                       "<h3>Haoly " + QApplication::applicationVersion() + "</h3><p><a href=\"https://haoly.app\">haoly.app</a></p><p>Qt "
                           + qVersion() + "</p>");
}

// MARK: Pictures

void MainWindow::tour(const QString &folder) {
    QDir().mkpath(folder);
    const auto save = [this, &folder](const QString &name) {
        // Twice: the first lets the layouts settle, and what they delete goes.
        for (int pass = 0; pass < 3; ++pass) {
            QApplication::sendPostedEvents(nullptr, QEvent::DeferredDelete);
            QApplication::processEvents();
        }
        grab().save(folder + '/' + m_core.locale() + '-' + name + ".png");
    };
    open("study");
    save("1-question");
    m_reveal->trigger();
    save("2-answer");
    m_favorite->trigger();
    choose("secondary");
    for (const char *choice : {"primary", "missed", "secondary"}) {
        m_core.act("reveal");
        choose(choice);
    }
    m_search->setText("他／她／它");
    applyFilter();
    m_core.act("reveal");
    save("3-concept");
    m_core.act("filter");
    open("mastered");
    save("4-mastered");
    open("packs");
    save("5-packs");
    m_core.act("openPack", {{"id", "CP002"}});
    save("6-packs-opened");
    open("listen");
    save("7-listen");
    for (int press = 0; press < 4; ++press) {
        QKeyEvent key(QEvent::KeyPress, Qt::Key_1, Qt::NoModifier, "1");
        QApplication::sendEvent(m_listen, &key);
    }
    save("8-listen-answered");
    open("chat");
    save("9-chat");
    open("stats");
    save("10-stats");
    open("study");
    SettingsDialog settings(m_core, m_speech, this);
    settings.show();
    QApplication::processEvents();
    settings.grab().save(folder + '/' + m_core.locale() + "-11-settings.png");
}
