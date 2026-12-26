#include "google.h"

#include <QCryptographicHash>
#include <QDesktopServices>
#include <QDir>
#include <QFile>
#include <QGuiApplication>
#include <QPointer>
#include <QProcess>
#include <QRandomGenerator>
#include <QStandardPaths>
#include <QUrl>
#include <QUrlQuery>

static QString randomText() {
    QByteArray bytes(32, Qt::Uninitialized);
    QRandomGenerator::system()->generate(bytes.begin(), bytes.end());
    return bytes.toBase64(QByteArray::Base64UrlEncoding | QByteArray::OmitTrailingEquals);
}

static QString folder() { return QStandardPaths::writableLocation(QStandardPaths::ApplicationsLocation); }
static constexpr auto handler = "app.haoly.Haoly.sign-in.desktop";

// Desktop entries quote what a shell would read otherwise, and % starts a code.
static QString quoted(QString path) {
    for (const char *special : {"\\", "\"", "`", "$"}) path.replace(QLatin1String(special), QString("\\\\") + special);
    return '"' + path.replace('%', "%%") + '"';
}

static void registerScheme(const QString &scheme) {
    const QString type = "x-scheme-handler/" + scheme;
    QDir().mkpath(folder());
    QFile file(folder() + '/' + handler);
    if (!file.open(QFile::WriteOnly)) return;
    const QString program = qEnvironmentVariable("APPIMAGE", QCoreApplication::applicationFilePath());
    file.write(("[Desktop Entry]\nType=Application\nName=Haoly\nNoDisplay=true\nExec=" + quoted(program)
                + " %u\nMimeType=" + type + ";\n").toUtf8());
    file.close();
    QProcess::execute("update-desktop-database", {folder()});
    QProcess::execute("xdg-mime", {"default", handler, type});
}

static void unregisterScheme() {
    if (QFile::remove(folder() + '/' + handler)) QProcess::startDetached("update-desktop-database", {folder()});
}

Google &Google::get() {
    static Google google;
    return google;
}

bool Google::isAnswer(const QString &argument) { return argument.startsWith("com.googleusercontent.apps."); }

void Google::ask(const QString &clientId, QObject *receiver, Done done) {
    // "123-abc.apps.googleusercontent.com" answers at "com.googleusercontent.apps.123-abc:".
    QStringList parts = clientId.split('.');
    std::reverse(parts.begin(), parts.end());
    const QString scheme = parts.join('.'), redirect = scheme + ":/oauth2redirect", verifier = randomText();
    m_state = randomText();
    m_result = {{"verifier", verifier}, {"redirect", redirect}};
    m_done = [receiver = QPointer(receiver), done = std::move(done)](const QJsonObject &result) {
        if (receiver) done(result);
    };
    registerScheme(scheme);

    const QByteArray challenge = QCryptographicHash::hash(verifier.toLatin1(), QCryptographicHash::Sha256)
        .toBase64(QByteArray::Base64UrlEncoding | QByteArray::OmitTrailingEquals);
    QUrlQuery query;
    query.setQueryItems({
        {"client_id", clientId}, {"redirect_uri", redirect}, {"response_type", "code"},
        {"scope", "openid%20email%20profile"}, {"code_challenge", challenge}, {"code_challenge_method", "S256"},
        {"state", m_state}, {"prompt", "select_account"},
    });
    QUrl page("https://accounts.google.com/o/oauth2/v2/auth");
    page.setQuery(query);
    QDesktopServices::openUrl(page);
}

void Google::answer(const QString &address) {
    const QUrlQuery query(QUrl(address).query());
    // An answer to a question nobody asked is not ours.
    if (m_state.isEmpty() || query.queryItemValue("state") != m_state) return;
    m_state.clear();
    unregisterScheme();
    const QString code = query.queryItemValue("code", QUrl::FullyDecoded);
    if (code.isEmpty()) return;
    m_result["code"] = code;
    m_done(m_result);
}
