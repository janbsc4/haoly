#include <QComboBox>
#include <QDesktopServices>
#include <QDialog>
#include <QJsonDocument>
#include <QLabel>
#include <QLineEdit>
#include <QPushButton>
#include <QSettings>
#include <QSignalSpy>
#include <QStandardPaths>
#include <QTemporaryDir>
#include <QTest>
#include <QTimer>
#include <QToolButton>
#include <QUrlQuery>
#include <memory>

#include "dialogs.h"
#include "google.h"
#include "look.h"
#include "mainwindow.h"

// The real window with the real core and cards, used from the keyboard and the mouse.
// HAOLY_PICTURES names a folder for pictures of what --tour does not reach.
class WindowTests : public QObject {
    Q_OBJECT

    QTemporaryDir m_folder;
    Core m_core;
    std::unique_ptr<Speech> m_speech;
    std::unique_ptr<MainWindow> m_window;
    QUrl m_opened;

    // What is written on every visible widget of a kind.
    template <typename Kind> static QStringList written(const QWidget *parent) {
        // New widgets only show once their layout has had its turn.
        QApplication::processEvents();
        QStringList texts;
        for (const Kind *found : parent->findChildren<Kind *>()) {
            if (found->isVisible()) texts += found->text();
        }
        return texts;
    }

    template <typename Kind = QPushButton> static bool press(const QWidget *parent, const QString &text) {
        QApplication::processEvents();
        for (Kind *found : parent->findChildren<Kind *>()) {
            if (!found->isVisible() || !found->isEnabled() || found->text() != text) continue;
            QTest::mouseClick(found, Qt::LeftButton);
            return true;
        }
        qWarning() << "No button says" << text << "among" << written<Kind>(parent);
        return false;
    }

    void save(QWidget *shown, const char *name) const {
        const QString folder = qEnvironmentVariable("HAOLY_PICTURES");
        if (folder.isEmpty()) return;
        QTest::qWait(50);
        QVERIFY(shown->grab().save(folder + '/' + m_core.locale() + '-' + name + ".png"));
    }

    static QStringList styled() {
        QStringList names;
        for (const QWidget *widget : QApplication::allWidgets()) {
            if (!widget->styleSheet().isEmpty()) names += widget->metaObject()->className();
        }
        return names;
    }

private slots:
    void open(const QUrl &url) { m_opened = url; }

    void initTestCase() {
        QStandardPaths::setTestModeEnabled(true);
        QSettings::setPath(QSettings::NativeFormat, QSettings::UserScope, m_folder.path());
        QCoreApplication::setOrganizationName("haoly");
        // A conversation from an earlier day, which the app started with a message that it hides.
        QFile library(HAOLY_RESOURCES "/library.json");
        QVERIFY(library.open(QFile::ReadOnly));
        const QJsonObject strings = QJsonDocument::fromJson(library.readAll())["strings"].toObject();
        for (const char *locale : {"es", "en"}) {
            const QByteArray start = strings[QLatin1String(locale)]["chat"]["startMessage"].toString().toUtf8();
            QFile chat(m_folder.filePath(QString("chat-guest-%1.json").arg(locale)));
            QVERIFY(chat.open(QFile::WriteOnly));
            chat.write(QByteArray(R"({"id": "8F0C3C1E-6B1B-4B43-9B57-0C6C6C0E9A11", "topic": "", "turns": [
                {"user": "%START%", "reply": {"kind": "conversation", "chinese": "你好！你叫什么名字？", "pinyin": "Nǐ hǎo! Nǐ jiào shénme míngzi?",
                 "meaning": "Hello! What is your name?", "feedback": "", "hint": "我叫…", "practicedCardIds": ["FC001"]}},
                {"user": "我叫安娜。你呢？", "reply": {"kind": "conversation", "chinese": "我叫小雷。", "pinyin": "Wǒ jiào Xiǎo Léi.",
                 "meaning": "My name is <b>Xiao Lei</b>.", "feedback": "", "hint": "", "practicedCardIds": [],
                 "naturalness": {"level": "natural", "explanation": "Just how one says it.", "betterChinese": ""}}}
            ]})").replace("%START%", start));
        }
        QVERIFY(m_core.start(HAOLY_RESOURCES, m_folder.path(), "en"));
        m_speech = std::make_unique<Speech>(true);
    }

    void init() {
        QTest::failOnWarning(QRegularExpression("There is no copy called"));
        m_core.act("filter");
        m_core.act("restart");
        m_window = std::make_unique<MainWindow>(m_core, *m_speech);
        m_window->setAttribute(Qt::WA_DeleteOnClose, false);
        m_window->show();
        m_window->activateWindow();
        QVERIFY(QTest::qWaitForWindowActive(m_window.get()));
        m_window->open("study");
    }

    void cleanup() {
        // Also while the widgets of the last screen are still there.
        QCOMPARE(styled(), QStringList());
        QCOMPARE(qApp->styleSheet(), QString());
        m_window.reset();
        m_core.setLocale("en");
    }

    void aCardIsAnsweredWithTheSpaceBar() {
        const QString first = m_core.session()["card"].toString();
        const auto counts = [this] { return m_core.state()["counts"]["study"].toInt(); };
        QTest::keyClick(m_window.get(), Qt::Key_Space);
        QVERIFY(m_core.session()["isRevealed"].toBool());
        QTest::keyClick(m_window.get(), Qt::Key_Space);
        QVERIFY(!m_core.session()["isRevealed"].toBool());
        QVERIFY(m_core.session()["card"].toString() != first);

        const int before = counts();
        QTest::keyClick(m_window.get(), Qt::Key_Space);
        QTest::keyClick(m_window.get(), Qt::Key_2);
        QCOMPARE(counts(), before - 1);
        QTest::keyClick(m_window.get(), Qt::Key_Z, Qt::ControlModifier);
        QCOMPARE(counts(), before);
    }

    void spacesInTheSearchFieldDoNotAnswerTheCard() {
        QTest::keyClick(m_window.get(), Qt::Key_F, Qt::ControlModifier);
        auto *field = qobject_cast<QLineEdit *>(QApplication::focusWidget());
        QVERIFY(field);
        QTest::keyClicks(field, "ni hao 1");
        QCOMPARE(field->text(), "ni hao 1");
        QCOMPARE(m_core.state()["query"].toString(), "ni hao 1");
        QVERIFY(!m_core.session()["isRevealed"].toBool());
        QTest::keyClick(field, Qt::Key_Return);
        QVERIFY(!field->hasFocus());
    }

    void everyScreenHasItsWords_data() {
        QTest::addColumn<QString>("locale");
        QTest::newRow("Spanish") << "es";
        QTest::newRow("English") << "en";
    }

    // Copy that is missing in a language fails the test, through init().
    void everyScreenHasItsWords() {
        QFETCH(QString, locale);
        m_core.setLocale(locale);
        m_window = std::make_unique<MainWindow>(m_core, *m_speech);
        m_window->setAttribute(Qt::WA_DeleteOnClose, false);
        m_window->show();
        for (const char *screen : {"study", "mastered", "favorites", "packs", "listen", "chat", "stats"}) {
            m_window->open(screen);
            QVERIFY2(!written<QLabel>(m_window.get()).join("").isEmpty(), screen);
            QCOMPARE(styled(), QStringList());
        }

        m_window->open("chat");
        save(m_window.get(), "chat");
        QVERIFY(press<QToolButton>(m_window.get(), m_core.text("chat.naturalnessLevels.natural").prepend("✓ ")));
        QVERIFY(written<QLabel>(m_window.get()).contains("Just how one says it."));
        for (auto *button : m_window->findChild<ChatPage *>()->findChildren<QToolButton *>()) {
            if (button->isCheckable()) button->setChecked(true);
        }
        save(m_window.get(), "chat-with-help");

        // One card, answered, ends the session.
        m_window->open("study");
        m_core.act("filter", {{"query", "他／她／它"}});
        while (m_core.session()["card"].isString()) {
            m_core.act("reveal");
            m_core.act("choose", {{"choice", "primary"}});
        }
        QVERIFY(written<QLabel>(m_window.get()).contains(m_core.text("summary.titles.study")));
        save(m_window.get(), "end");
        m_core.act("filter", {{"query", "zzzz"}});
        QVERIFY(written<QLabel>(m_window.get()).contains(m_core.text("empty.filtered")));

        SignInDialog signIn(m_core, m_window.get());
        signIn.show();
        save(&signIn, "sign-in");
        QVERIFY(press(&signIn, m_core.text("account.signIn.createAccount")));
        save(&signIn, "create-account");
        QVERIFY(press(&signIn, m_core.text("account.signIn.haveAccount")));
        QVERIFY(press(&signIn, m_core.text("account.signIn.forgotPassword")));
        QVERIFY(press(&signIn, m_core.text("account.signIn.backToSignIn")));
        QCOMPARE(styled(), QStringList());
    }

    void lettersThatLookLikeMarkupAreShownAsTheyAre() {
        m_window->open("chat");
        for (auto *button : m_window->findChildren<QToolButton *>()) {
            if (button->text() == m_core.text("chat.meaning")) button->setChecked(true);
        }
        for (const QLabel *label : m_window->findChildren<QLabel *>()) {
            if (!label->text().contains("<b>")) continue;
            QCOMPARE(label->textFormat(), Qt::PlainText);
            return;
        }
        QFAIL("The meaning is not shown");
    }

    void theLanguageIsChosenInTheSettings() {
        QSignalSpy chosen(m_window.get(), &MainWindow::languageChosen);
        QTimer::singleShot(0, this, [] {
            QWidget *dialog = QApplication::activeModalWidget();
            QVERIFY(dialog);
            auto *language = dialog->findChild<QComboBox *>();
            language->setCurrentIndex(language->findData("es"));
            emit language->activated(language->currentIndex());
        });
        for (QAction *action : m_window->findChildren<QAction *>()) {
            if (action->menuRole() == QAction::PreferencesRole) action->trigger();
        }
        QCOMPARE(chosen.count(), 1);
        QCOMPARE(chosen[0][0].toString(), "es");
    }

    void googleOnlyGetsToAnswerWhatWasAsked() {
        QDesktopServices::setUrlHandler("https", this, "open");
        int answers = 0;
        QJsonObject result;
        Google::get().ask("123-abc.apps.googleusercontent.com", this, [&](const QJsonObject &answer) {
            ++answers;
            result = answer;
        });
        QCOMPARE(m_opened.host(), "accounts.google.com");
        const QUrlQuery asked(m_opened);
        const QString redirect = asked.queryItemValue("redirect_uri", QUrl::FullyDecoded);
        QCOMPARE(redirect, "com.googleusercontent.apps.123-abc:/oauth2redirect");
        const QString handler = QStandardPaths::writableLocation(QStandardPaths::ApplicationsLocation)
            + "/app.haoly.Haoly.sign-in.desktop";
        QVERIFY(QFile::exists(handler));

        Google::get().answer(redirect + "?code=forged&state=guess");
        QCOMPARE(answers, 0);
        Google::get().answer(redirect + "?code=4%2Fab&state=" + asked.queryItemValue("state"));
        QCOMPARE(answers, 1);
        QCOMPARE(result["code"].toString(), "4/ab");
        QCOMPARE(result["redirect"].toString(), redirect);
        QVERIFY(!QFile::exists(handler));
        // Nor twice.
        Google::get().answer(redirect + "?code=again&state=" + asked.queryItemValue("state"));
        QCOMPARE(answers, 1);
        QDesktopServices::unsetUrlHandler("https");
    }
};

QTEST_MAIN(WindowTests)
#include "windowtests.moc"
