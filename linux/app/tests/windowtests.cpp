#include <QComboBox>
#include <QDesktopServices>
#include <QDialog>
#include <QDir>
#include <QHoverEvent>
#include <QJsonDocument>
#include <QLabel>
#include <QLineEdit>
#include <QListWidget>
#include <QMenu>
#include <QPushButton>
#include <QRadioButton>
#include <QSettings>
#include <QSignalSpy>
#include <QStandardPaths>
#include <QStatusBar>
#include <QTemporaryDir>
#include <QTest>
#include <QTimer>
#include <QToolButton>
#include <QTreeWidget>
#include <QUrlQuery>
#include <algorithm>
#include <memory>

#include "dialogs.h"
#include "google.h"
#include "look.h"
#include "mainwindow.h"
#include "mastery.h"
#include "updater.h"
#include "voice.h"

// The real window with the real core and cards, used from the keyboard and the mouse.
// HAOLY_PICTURES names a folder for pictures of what --tour does not reach.
class WindowTests : public QObject {
    Q_OBJECT

    QTemporaryDir m_folder, m_cache;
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
        QVERIFY(m_cache.isValid() && qputenv("XDG_CACHE_HOME", m_cache.path().toUtf8()));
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
        m_speech = std::make_unique<Speech>(QString());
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
        // Not the card itself: its other direction may come next.
        const int first = m_core.session()["presentation"].toInt();
        const auto counts = [this] { return m_core.state()["counts"]["study"].toInt(); };
        QTest::keyClick(m_window.get(), Qt::Key_Space);
        QVERIFY(m_core.session()["isRevealed"].toBool());
        QTest::keyClick(m_window.get(), Qt::Key_Space);
        QVERIFY(!m_core.session()["isRevealed"].toBool());
        QVERIFY(m_core.session()["presentation"].toInt() != first);

        const int before = counts();
        QTest::keyClick(m_window.get(), Qt::Key_Space);
        QTest::keyClick(m_window.get(), Qt::Key_2);
        QCOMPARE(counts(), before - 1);
        QTest::keyClick(m_window.get(), Qt::Key_Z, Qt::ControlModifier);
        QCOMPARE(counts(), before);
    }

    void whatIsRarelyDoneWithACardIsInItsMenu() {
        QToolButton *button = nullptr;
        for (auto *each : m_window->findChildren<QToolButton *>()) {
            if (each->text() == m_core.text("cardMenu")) button = each;
        }
        QVERIFY(button && button->isEnabled());
        const QList<QAction *> actions = button->menu()->actions();
        QCOMPARE(actions.size(), 3);
        const QString id = m_core.session()["card"].toString();
        QVERIFY(actions[0]->text().startsWith(id + " · ") && !actions[0]->isEnabled());
        for (const QString &text : written<QLabel>(m_window.get())) QVERIFY(!text.contains(id));

        // Also before the answer is shown.
        QCOMPARE(actions[1]->text(), m_core.text("decisions.alreadyKnown"));
        const int before = m_core.state()["mastered"].toInt();
        actions[1]->trigger();
        QCOMPARE(m_core.state()["mastered"].toInt(), before + 1);
        const int skipped = m_core.session()["skipped"].toInt();
        actions[2]->trigger();
        QCOMPARE(m_core.session()["skipped"].toInt(), skipped + 1);

        m_window->open("packs");
        QVERIFY(!button->isEnabled());
    }

    void aMasteredCardFliesAwayAndLeavesNothingBehind() {
        auto *study = m_window->findChild<StudyPage *>();
        const QRect from(study->mapTo(m_window.get(), QPoint(40, 40)), QSize(400, 300));
        QPixmap card(from.size());
        card.fill(Qt::white);
        QPointer<MasteryMoment> moment = new MasteryMoment(m_window.get(), card, from, QRect(20, 90, 24, 24));
        QTest::qWait(250);
        save(m_window.get(), "mastered-stamp");
        // The next card can already be answered under it.
        QVERIFY(press(m_window.get(), m_core.text("reveal")));
        QVERIFY(m_core.session()["isRevealed"].toBool());
        save(m_window.get(), "mastered-flight");
        QTRY_VERIFY(!moment);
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

    void signingInAsksWhatToKeepOnlyWhenSomethingWasStudied() {
        const QString joins = m_core.text("account.signIn.guest.joins"), nothing = m_core.text("account.signIn.guest.nothingHere");
        bool isFresh = false;
        m_core.request("startOver", {}, this, [&](const QJsonObject &) { isFresh = true; });
        QTRY_VERIFY(isFresh);
        {
            SignInDialog dialog(m_core, m_window.get());
            dialog.show();
            QCOMPARE(written<QRadioButton>(&dialog), QStringList());
            QVERIFY(written<QLabel>(&dialog).contains(nothing));
        }
        m_core.act("reveal");
        m_core.act("choose", {{"choice", "secondary"}});
        SignInDialog dialog(m_core, m_window.get());
        dialog.show();
        const QStringList choices{m_core.text("account.signIn.guest.join"), m_core.text("account.signIn.guest.discard")};
        QCOMPARE(written<QRadioButton>(&dialog), choices);
        QVERIFY(dialog.findChildren<QRadioButton *>().first()->isChecked());
        for (const QLabel *label : dialog.findChildren<QLabel *>()) {
            if (label->isVisible()) QVERIFY2(label->height() >= label->heightForWidth(label->width()), qPrintable("Cut off: " + label->text()));
        }
        save(&dialog, "sign-in-after-studying");
        dialog.findChildren<QRadioButton *>().last()->click();
        QVERIFY(dialog.findChildren<QRadioButton *>().last()->isChecked());
        QVERIFY(press(&dialog, m_core.text("account.signIn.createAccount")));
        QCOMPARE(written<QRadioButton>(&dialog), QStringList());
        QVERIFY(written<QLabel>(&dialog).contains(joins));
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

    void aSelectedIconKeepsTheColorOfTheOthers() {
        QPixmap plain(16, 16), selected(16, 16);
        plain.fill(Qt::black);
        selected.fill(Qt::white);
        QIcon icon(plain);
        icon.addPixmap(selected, QIcon::Selected);
        QListWidget list;
        list.setItemDelegate(new Look::SelectionDelegate(&list));
        list.addItem(new QListWidgetItem(icon, {}));
        list.setCurrentRow(0);
        list.show();
        QApplication::processEvents();
        const QRect row = list.visualItemRect(list.item(0));
        const QImage picture = list.viewport()->grab(row).toImage();
        int dark = 0, tinted = 0;
        for (int x = 0; x < picture.width(); ++x) {
            const QColor color = picture.pixelColor(x, picture.height() / 2);
            dark += color.lightness() < 20;
            tinted += color.lightness() >= 20 && color != list.palette().color(QPalette::Base);
        }
        QVERIFY2(dark >= 14, "The icon is not drawn as it is elsewhere");
        QVERIFY2(tinted > 0, "The selected row is not marked");
    }

    void whatIsSelectedAndWhatThePointerIsOnAreMarkedInTheSameShape() {
        auto *sidebar = m_window->findChild<QTreeWidget *>();
        QWidget *rows = sidebar->viewport();
        // One without a count, whose bold digits would reach further.
        QTreeWidgetItem *other = sidebar->topLevelItem(3);
        const QRect row(0, sidebar->visualItemRect(other).top(), rows->width(), sidebar->visualItemRect(other).height());
        // The row and the ones around it.
        const auto picture = [&] { return rows->grab(row.adjusted(0, -row.height(), 0, row.height())).toImage(); };
        m_window->open("stats");
        const QImage plain = picture();
        const auto marked = [&] {
            const QImage now = picture();
            QRect changed;
            for (int y = 0; y < now.height(); ++y) {
                for (int x = 0; x < now.width(); ++x) {
                    // Smooth edges reach one pixel further, too faint to see.
                    if (qAbs(qGray(now.pixel(x, y)) - qGray(plain.pixel(x, y))) > 3) changed |= QRect(x, y, 1, 1);
                }
            }
            return changed;
        };
        const auto point = [&](QPointF at) {
            QHoverEvent event(QEvent::HoverMove, at, rows->mapToGlobal(at), QPointF(-1, -1));
            QApplication::sendEvent(rows, &event);
        };
        point(QRectF(row).center());
        const QRect pointed = marked();
        // In the pixels of the screen, like the picture of three rows.
        const int height = plain.height() / 3;
        QVERIFY2(pointed.height() > height / 2, "What the pointer is on is not marked");
        QVERIFY2(pointed.height() < height, "The marks of two rows touch");
        save(sidebar, "pointed");
        sidebar->setCurrentItem(other);
        QCOMPARE(marked(), pointed);
        sidebar->setFocus();
        QCOMPARE(marked(), pointed);
        save(sidebar, "pointed-and-selected");
        point(QPointF(5, rows->height() - 1));
        QCOMPARE(marked(), pointed);
    }

    void textCanStillBeReadWhenTheDesktopTurnsDark() {
        QWidget window;
        QLabel *quiet = Look::quiet(Look::label("quiet"));
        QLabel *wrong = Look::colored(Look::quiet(Look::label("wrong")), Look::Wrong);
        quiet->setParent(&window);
        wrong->setParent(&window);
        window.show();
        QApplication::processEvents();
        const auto lightness = [](const QLabel *label) {
            return label->palette().color(QPalette::WindowText).lightness();
        };
        const QPalette before = QApplication::palette();
        QVERIFY(lightness(quiet) < 100 && lightness(wrong) < 100);
        QApplication::setPalette(QPalette(QColor("#202326"), QColor("#202326")));
        QApplication::processEvents();
        const int quietInTheDark = lightness(quiet), wrongInTheDark = lightness(wrong);
        const QColor mark = wrong->palette().color(QPalette::WindowText);
        const QColor expected = Look::color(Look::Wrong, QApplication::palette());
        QApplication::setPalette(before);
        QVERIFY2(quietInTheDark > 150 && wrongInTheDark > 150, "The text is as dark as what is behind it");
        QCOMPARE(mark, expected);
    }

    void theMenuIsBehindAButtonThatIsAlwaysThere() {
        // From when there was a menu bar and the toolbar could be hidden.
        QSettings().setValue("window", QByteArray::fromHex("000000ff00000000fd00000000"));
        for (const char *locale : {"es", "en"}) {
            m_core.setLocale(locale);
            m_window = std::make_unique<MainWindow>(m_core, *m_speech);
            m_window->setAttribute(Qt::WA_DeleteOnClose, false);
            m_window->resize(m_window->minimumSize());
            m_window->show();
            QVERIFY(QTest::qWaitForWindowActive(m_window.get()));
            // Some styles add an empty one, which takes no space.
            QVERIFY(!m_window->menuWidget() || m_window->menuWidget()->height() == 0);
            QToolButton *button = nullptr;
            for (auto *each : m_window->findChildren<QToolButton *>()) {
                if (each->text() == m_core.both("Menú", "Menu")) button = each;
            }
            QVERIFY(button && button->isVisible());
            save(m_window.get(), "narrow");

            QMenu *shown = nullptr;
            QTimer::singleShot(50, this, [&] {
                shown = qobject_cast<QMenu *>(QApplication::activePopupWidget());
                if (!shown) return;
                save(shown, "menu");
                shown->close();
            });
            QTest::keyClick(m_window.get(), Qt::Key_F10);
            QTRY_COMPARE(shown, button->menu());
        }
    }

    void everyShortcutInTheMenuWorksWhileItIsClosed() {
        int checked = 0;
        for (const QMenu *menu : m_window->findChildren<QMenu *>()) {
            for (const QAction *action : menu->actions()) {
                if (action->shortcut().isEmpty()) continue;
                ++checked;
                QVERIFY2(m_window->actions().contains(action), qPrintable(action->text()));
            }
        }
        QVERIFY2(checked > 20, qPrintable(QString::number(checked)));
        QTest::keyClick(m_window.get(), Qt::Key_4, Qt::ControlModifier);
        QVERIFY(m_window->findChild<PacksPage *>()->isVisible());
        QTest::keyClick(m_window.get(), Qt::Key_1, Qt::ControlModifier);
        QVERIFY(m_window->findChild<StudyPage *>()->isVisible());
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

    void theVoiceReadsPinyin_data() {
        QTest::addColumn<QString>("pinyin");
        QTest::addColumn<QString>("said");
        QTest::newRow("sentences") << "Nǐ hǎo! Wǒ jiào Xiǎo Léi." << "ni2 hao3 ! | wo3 jiao4 xiao3 lei2 .";
        QTest::newRow("a word on its own") << "nǚ" << "nv3 .";
        QTest::newRow("third tones in a row") << "Wǒ hěn hǎo." << "wo2 hen2 hao3 .";
        QTest::newRow("an apostrophe") << "nǚ'ér" << "nv3 er2 .";
        QTest::newRow("a syllable that takes the consonant") << "míngē" << "min2 ge1 .";
        QTest::newRow("儿 in one syllable") << "Hǎowánr!" << "hao3 wan2 er5 !";
        QTest::newRow("two readings") << "shuí / shéi" << "shui2 , shui2 .";
        QTest::newRow("a name") << "Wǒ jiào Pablo, nǐ ne?" << "wo3 jiao4 p a b l o , ni3 ne5 ?";
        QTest::newRow("letters") << "a, o, ü" << "a1 , o1 , yu1 .";
        QTest::newRow("nothing") << " … " << "";
    }

    void theVoiceReadsPinyin() {
        QFETCH(QString, pinyin);
        QFETCH(QString, said);
        QStringList sentences;
        for (const QStringList &sentence : Voice(HAOLY_VOICE).sentences(pinyin)) sentences += sentence.join(' ');
        QCOMPARE(sentences.join(" | "), said);
    }

    // The cards say how each character is read. Third tones in a row are left out.
    void theVoiceKnowsEverySyllableOfTheCards() {
        const Voice voice(HAOLY_VOICE);
        QFile file(HAOLY_RESOURCES "/library.json");
        QVERIFY(file.open(QFile::ReadOnly));
        int compared = 0;
        for (const QJsonValue card : QJsonDocument::fromJson(file.readAll())["cards"].toArray()) {
            for (const char *part : {"word", "example"}) {
                const QJsonValue text = card[QLatin1String(part)];
                const QString pinyin = text["pinyin"]["text"].toString();
                // Names and letters have no characters of their own.
                static const QRegularExpression latin("[A-Za-z]");
                if (!text["readings"].isArray() || text["hanzi"]["text"].toString().contains(latin)) continue;
                const auto withoutThirds = [](QString said) { return said.replace('3', '2'); };
                QString expected, said;
                for (const QJsonValue reading : text["readings"].toArray()) {
                    // 儿 has only the letter r.
                    expected += reading == "r" ? QString("er5") : voice.sentences(reading.toString()).value(0).value(0);
                }
                for (const QStringList &sentence : voice.sentences(pinyin)) {
                    for (const QString &token : sentence) said += token.size() > 1 ? token : QString();
                }
                QCOMPARE(withoutThirds(said), withoutThirds(expected));
                ++compared;
            }
        }
        QVERIFY2(compared > 1200, qPrintable(QString::number(compared)));
    }

    void theVoiceSpeaksAndReportsToNobody() {
        Voice voice(HAOLY_VOICE);
        const auto seconds = [&voice](float slowness) {
            const std::vector<float> samples = voice.say({"ni2", "hao3", "."}, slowness);
            const auto isLoud = [](float sample) { return std::abs(sample) > 0.05f; };
            const auto first = std::ranges::find_if(samples, isLoud);
            const auto last = std::ranges::find_if(samples.rbegin(), samples.rend(), isLoud).base();
            return double(last - first) / Voice::samplesPerSecond;
        };
        const double normal = seconds(1), slow = seconds(1.6f);
        QVERIFY2(normal > 0.4 && normal < 1.5, qPrintable(QString::number(normal)));
        QVERIFY2(slow > normal * 1.4 && slow < normal * 1.8, qPrintable(QString::number(slow / normal)));
        // ONNX Runtime leaves an ID there for its reports to Microsoft.
        QCOMPARE(QDir(qEnvironmentVariable("XDG_CACHE_HOME")).entryList(QDir::AllEntries | QDir::NoDotAndDotDot), QStringList());
    }

    // Signed with a key made for this test. It refuses to start with what our own AppImage sets.
    void onlyASignedNewerVersionThatStartsReplacesTheApp() {
        const QByteArray key = "eBQfz5WWVMPOiB0/v+XPGLcBavl7hfvod1OotsjS/I8=";
        const QByteArray signature = "4OZIagCchL6SHC/zclGICXRoDu/7K6qVB0OpclPHvWTj3zfIciJGgkabR4s3LILqe4wP2RkfQmU0zmIkLmXxAw==";
        const QByteArray newer = "#!/bin/sh\n[ -z \"$LD_LIBRARY_PATH$APPDIR\" ] && echo \"Haoly 9.9, Qt 6.8.3\"\n";
        const auto restore = qScopeGuard([path = qgetenv("LD_LIBRARY_PATH")] {
            qunsetenv("APPDIR");
            path.isEmpty() ? qunsetenv("LD_LIBRARY_PATH") : qputenv("LD_LIBRARY_PATH", path);
        });
        qputenv("APPDIR", "/tmp/.mount_haoly");
        qputenv("LD_LIBRARY_PATH", "/tmp/.mount_haoly/usr/qt/lib");
        QTemporaryDir folder;
        const QString own = folder.filePath("haoly.AppImage"), file = folder.filePath(".new");
        const auto write = [](const QString &path, const QByteArray &content) {
            QFile written(path);
            return written.open(QFile::WriteOnly) && written.write(content) == content.size();
        };
        const auto read = [](const QString &path) {
            QFile saved(path);
            return saved.open(QFile::ReadOnly) ? saved.readAll() : QByteArray();
        };
        QVERIFY(write(own, "old") && write(file, newer + "#"));
        QVERIFY(!Updater::install(file, signature, "9.9", key, own));
        QVERIFY(write(file, newer));
        QVERIFY(!Updater::install(file, "", "9.9", key, own));
        QVERIFY(!Updater::install(file, signature, "9.9", "", own));
        // An older release than was promised.
        QVERIFY(!Updater::install(file, signature, "9.10", key, own));
        QCOMPARE(read(own), QByteArray("old"));

        QVERIFY(Updater::install(file, signature, "9.9", key, own));
        QCOMPARE(read(own), newer);
        QVERIFY(QFileInfo(own).isExecutable() && !QFile::exists(file));
    }

    void onlyItsOwnAppImageIsReplaced() {
        const auto restore = qScopeGuard([] { qunsetenv("APPDIR"); qunsetenv("APPIMAGE"); });
        QVERIFY(Updater::ownFile().isEmpty());
        QTemporaryDir folder;
        const QString path = QFileInfo(folder.path()).canonicalFilePath() + "/some.AppImage";
        QFile file(path);
        QVERIFY(file.open(QFile::WriteOnly));
        qputenv("APPIMAGE", path.toUtf8());
        // Opened from another app's AppImage.
        qputenv("APPDIR", folder.path().toUtf8());
        QVERIFY(Updater::ownFile().isEmpty());
        qputenv("APPDIR", QCoreApplication::applicationDirPath().toUtf8());
        QCOMPARE(Updater::ownFile(), path);
        // Moved or deleted since.
        QVERIFY(file.remove());
        QVERIFY(Updater::ownFile().isEmpty());
    }

    void theStatusBarSaysThatAnUpdateIsReady() {
        m_window->showUpdate("9.9");
        QVERIFY(written<QLabel>(m_window->statusBar()).contains("Haoly 9.9 opens next time"));
        save(m_window.get(), "update");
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
