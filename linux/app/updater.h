#pragma once
#include <QObject>
#include <QThread>
#include <memory>

#include "core.h"

// Keeps the AppImage up to date (ADR 0011): downloads the version that the website offers and puts
// it in the place of the file that is open, which runs on until it is closed.
class Updater : public QObject {
    Q_OBJECT

public:
    // `key` is the public one of the updates, in Base64. Without it nothing is ever updated.
    Updater(Core &core, const QString &version, const QByteArray &key) : m_core(core), m_version(version), m_key(key) {}
    ~Updater() override;

    void start();
    // The version that opens next time, or nothing when it is still this one.
    QString installed() const { return m_installed; }

    // The AppImage that this app runs from, or nothing when it runs from elsewhere or cannot
    // replace it.
    static QString ownFile();
    // Puts `file` in the place of `own` if it is signed, starts here and is that version.
    // It takes a few seconds.
    static bool install(const QString &file, const QByteArray &signature, const QString &version,
                        const QByteArray &key, const QString &own);

signals:
    void done();

private:
    Core &m_core;
    QString m_version, m_installed;
    QByteArray m_key;
    std::unique_ptr<QThread> m_work;
};
