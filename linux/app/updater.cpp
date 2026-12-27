#include "updater.h"

#include <QCoreApplication>
#include <QFileInfo>
#include <QLibrary>
#include <QProcess>
#include <QSettings>
#include <QStorageInfo>
#include <cstdio>

Updater::~Updater() {
    if (m_work) m_work->wait();
}

void Updater::start() {
    const QString own = ownFile();
    if (m_key.isEmpty() || own.isEmpty()) return;
    const QString folder = QFileInfo(own).path();
    // Three times what it needs, not to be what fills the disk.
    if (QStorageInfo(folder).bytesAvailable() < 3 * QFileInfo(own).size()) return;

    const QJsonObject arguments{
        {"version", m_version}, {"folder", folder}, {"refused", QSettings().value("refusedUpdate").toString()},
    };
    // Without a connection it is tried again at the next launch, from where it was.
    m_core.request("update", arguments, this, [this, own](const QJsonObject &reply) {
        const QJsonObject update = reply["update"].toObject();
        if (update.isEmpty()) return;
        const QString file = update["file"].toString(), version = update["version"].toString();
        const auto isInstalled = std::make_shared<bool>(false);
        m_work.reset(QThread::create([=, key = m_key, signature = update["signature"].toString().toLatin1()] {
            *isInstalled = install(file, signature, version, key, own);
        }));
        connect(m_work.get(), &QThread::finished, this, [=, this] {
            if (*isInstalled) {
                m_installed = version;
                emit done();
            } else {
                // Not downloaded again at every launch.
                QSettings().setValue("refusedUpdate", version);
                QFile::remove(file);
            }
        });
        m_work->start();
    });
}

QString Updater::ownFile() {
    // Whoever opened us may be an AppImage as well and have left us its variables.
    const QString mounted = QFileInfo(qEnvironmentVariable("APPDIR")).canonicalFilePath();
    const QString program = QFileInfo(QCoreApplication::applicationFilePath()).canonicalFilePath();
    if (mounted.isEmpty() || !program.startsWith(mounted + '/')) return {};
    const QFileInfo file(QFileInfo(qEnvironmentVariable("APPIMAGE")).canonicalFilePath());
    return file.isFile() && file.isWritable() && QFileInfo(file.path()).isWritable() ? file.filePath() : QString();
}

// With the system's OpenSSL, which its curl brings.
static bool isSigned(const QString &path, const QByteArray &signature, const QByteArray &key) {
    QFile file(path);
    if (key.size() != 32 || signature.size() != 64 || !file.open(QFile::ReadOnly)) return false;
    const uchar *content = file.map(0, file.size());
    if (!content) return false;

    QLibrary crypto("crypto", 3);
    const auto newKey = reinterpret_cast<void *(*)(int, void *, const uchar *, size_t)>(crypto.resolve("EVP_PKEY_new_raw_public_key"));
    const auto freeKey = reinterpret_cast<void (*)(void *)>(crypto.resolve("EVP_PKEY_free"));
    const auto newContext = reinterpret_cast<void *(*)()>(crypto.resolve("EVP_MD_CTX_new"));
    const auto freeContext = reinterpret_cast<void (*)(void *)>(crypto.resolve("EVP_MD_CTX_free"));
    const auto begin = reinterpret_cast<int (*)(void *, void *, void *, void *, void *)>(crypto.resolve("EVP_DigestVerifyInit"));
    const auto verify = reinterpret_cast<int (*)(void *, const uchar *, size_t, const uchar *, size_t)>(crypto.resolve("EVP_DigestVerify"));
    if (!newKey || !freeKey || !newContext || !freeContext || !begin || !verify) return false;

    constexpr int ed25519 = 1087;
    void *publicKey = newKey(ed25519, nullptr, reinterpret_cast<const uchar *>(key.constData()), key.size());
    void *context = newContext();
    // Only 1 is a yes; errors are negative.
    const bool isValid = publicKey && context && begin(context, nullptr, nullptr, nullptr, publicKey) == 1
        && verify(context, reinterpret_cast<const uchar *>(signature.constData()), signature.size(), content, file.size()) == 1;
    freeContext(context);
    freeKey(publicKey);
    return isValid;
}

// An old release is signed as well, and a new one may need what this system does not have.
static bool starts(const QString &file, const QString &version) {
    QProcess app;
    QProcessEnvironment environment = QProcessEnvironment::systemEnvironment();
    // What our own AppImage has set, with which the new one would find our libraries.
    for (const char *name : {"APPIMAGE", "APPDIR", "ARGV0", "OWD", "LD_LIBRARY_PATH", "QT_PLUGIN_PATH", "QT_QPA_PLATFORMTHEME"}) {
        environment.remove(name);
    }
    app.setProcessEnvironment(environment);
    app.start(file, {"--version"});
    return app.waitForFinished(20'000) && app.exitStatus() == QProcess::NormalExit && app.exitCode() == 0
        && app.readAllStandardOutput().startsWith("Haoly " + version.toUtf8() + ',');
}

bool Updater::install(const QString &file, const QByteArray &signature, const QString &version,
                      const QByteArray &key, const QString &own) {
    // Nothing of it runs before this.
    if (!isSigned(file, QByteArray::fromBase64(signature), QByteArray::fromBase64(key))) return false;
    if (!QFile::setPermissions(file, QFile::permissions(own) | QFile::ReadOwner | QFile::ExeOwner)) return false;
    // Unlike QFile::rename, this replaces the old file in one step.
    return starts(file, version) && std::rename(QFile::encodeName(file), QFile::encodeName(own)) == 0;
}
