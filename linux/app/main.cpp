#include <QApplication>
#include <QCommandLineParser>
#include <QDir>
#include <QIcon>
#include <QLibraryInfo>
#include <QLocalServer>
#include <QLocalSocket>
#include <QLocale>
#include <QPointer>
#include <QSettings>
#include <QStandardPaths>
#include <QStyleHints>
#include <QTemporaryDir>
#include <QTimer>
#include <QTranslator>
#include <QtVersionChecks>

#include "google.h"
#include "look.h"
#include "mainwindow.h"
#include "updater.h"

static const QString socketName = "app.haoly.Haoly";

// Hands what we were opened with to the Haoly that is already open. Two would overwrite each
// other's progress.
static bool isAlreadyOpen(const QString &message) {
    QLocalSocket socket;
    socket.connectToServer(socketName);
    if (!socket.waitForConnected(500)) return false;
    // Lets the other one come to the front on Wayland.
    socket.write((qEnvironmentVariable("XDG_ACTIVATION_TOKEN") + '\n' + message).toUtf8());
    socket.waitForBytesWritten(500);
    return true;
}

int main(int argc, char *argv[]) {
    QCoreApplication::setApplicationName("haoly");
    QCoreApplication::setApplicationVersion(HAOLY_VERSION);
    // AppRun asks this to find out whether the app can use the system's Qt, before there is any window.
    if (argc == 2 && qstrcmp(argv[1], "--version") == 0) {
        printf("Haoly %s, Qt %s\n", HAOLY_VERSION, qVersion());
        return 0;
    }
    QApplication app(argc, argv);
    QApplication::setApplicationDisplayName("Haoly");
    QApplication::setDesktopFileName("app.haoly.Haoly");
    Look::useAccent();
    // Once the desktop's new palette is in place.
    QObject::connect(QApplication::styleHints(), &QStyleHints::colorSchemeChanged, &app, &Look::useAccent, Qt::QueuedConnection);
    const QString share = QApplication::applicationDirPath() + "/../share/haoly";
    QApplication::setWindowIcon(QIcon::fromTheme("app.haoly.Haoly", QIcon(share + "/haoly.png")));

    QCommandLineParser parser;
    parser.addHelpOption();
    parser.addVersionOption();
    const QCommandLineOption tour("tour", "Save a picture of every screen, starting from nothing, and quit.", "folder");
    parser.addOption(tour);
    parser.addPositionalArgument("address", "What a browser opened with Haoly.", "[address]");
    parser.process(app);
    const QString address = parser.positionalArguments().value(0);
    const bool isTour = parser.isSet(tour);

    // A tour touches nothing of the learner's.
    QTemporaryDir empty;
    if (isTour) QSettings::setPath(QSettings::NativeFormat, QSettings::UserScope, empty.path());
    QCoreApplication::setOrganizationName("haoly");
    if (!isTour && isAlreadyOpen(address)) return 0;

    const QString system = QLocale::system().uiLanguages().value(0).left(2) == "es" ? "es" : "en";
    QString locale = QSettings().value("locale", system).toString();
    const QString data = isTour ? empty.path() : QStandardPaths::writableLocation(QStandardPaths::GenericDataLocation) + "/haoly";
    Look::loadHanziFont(share + "/hanzi.otf");
    Core core;
    if (!core.start(share + "/content", data, locale)) return 1;
    Speech speech(isTour ? QString() : share + "/voice");

    Updater updater(core, HAOLY_VERSION, HAOLY_UPDATE_KEY);

    QTranslator translator;
    QPointer<MainWindow> window;
    const std::function<void(const QString &)> show = [&](const QString &language) {
        QLocale::setDefault(QLocale(language));
        // The words of Qt's own dialogs and menus.
        QCoreApplication::removeTranslator(&translator);
        if (translator.load("qtbase_" + language, QLibraryInfo::path(QLibraryInfo::TranslationsPath))) {
            QCoreApplication::installTranslator(&translator);
        }
        window = new MainWindow(core, speech);
        QObject::connect(window, &MainWindow::languageChosen, &app, [&, old = window](const QString &chosen) {
            QSettings().setValue("locale", chosen);
            core.setLocale(chosen);
            // The new one takes the place of the old one, so it saves its own first.
            QApplication::setQuitOnLastWindowClosed(false);
            old->close();
            show(chosen);
            QApplication::setQuitOnLastWindowClosed(true);
        }, Qt::QueuedConnection);
        if (!updater.installed().isEmpty()) window->showUpdate(updater.installed());
        window->show();
    };
    show(locale);

    if (isTour) {
        const QString folder = QDir(parser.value(tour)).absolutePath();
        for (const char *language : {"es", "en"}) {
            core.setLocale(language);
            delete window;
            show(language);
            window->tour(folder);
        }
        return 0;
    }

    QObject::connect(&updater, &Updater::done, &app, [&] {
        if (window) window->showUpdate(updater.installed());
    });
    // Once the launch is over.
    QTimer::singleShot(5000, &updater, &Updater::start);

    QLocalServer server;
    server.setSocketOptions(QLocalServer::UserAccessOption);
    // Left behind if the last run was killed: nobody answered on it.
    QLocalServer::removeServer(socketName);
    server.listen(socketName);
    QObject::connect(&server, &QLocalServer::newConnection, &app, [&] {
        QLocalSocket *socket = server.nextPendingConnection();
        QObject::connect(socket, &QLocalSocket::disconnected, &app, [&, socket] {
            const QString message = QString::fromUtf8(socket->readAll());
            socket->deleteLater();
            const QString address = message.section('\n', 1);
            if (Google::isAnswer(address)) Google::get().answer(address);
            if (!window) return;
            qputenv("XDG_ACTIVATION_TOKEN", message.section('\n', 0, 0).toUtf8());
            window->setWindowState(window->windowState() & ~Qt::WindowMinimized);
            window->raise();
            window->activateWindow();
        });
    });
    return QApplication::exec();
}
