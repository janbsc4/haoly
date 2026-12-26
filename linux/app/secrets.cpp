#include "secrets.h"

#include <QFile>
#include <QLibrary>
#include <QSaveFile>
#include <cstring>

// From libsecret/secret-schema.h. The library is loaded only if the system has it.
struct SecretSchema {
    const char *name;
    int flags;
    struct {
        const char *name;
        int type;
    } attributes[32];
    int reserved;
    void *reserved1[7];
};

static const SecretSchema schema = {"app.haoly.Haoly", 0, {{"use", 0}}, 0, {}};
static QString fallback;

struct Keyring {
    char *(*lookup)(const SecretSchema *, void *, void **, ...) = nullptr;
    int (*store)(const SecretSchema *, const char *, const char *, const char *, void *, void **, ...) = nullptr;
    int (*clear)(const SecretSchema *, void *, void **, ...) = nullptr;
    void (*free)(char *) = nullptr;

    Keyring() {
        QLibrary library("secret-1", 0);
        if (!library.load()) return;
        lookup = reinterpret_cast<decltype(lookup)>(library.resolve("secret_password_lookup_sync"));
        store = reinterpret_cast<decltype(store)>(library.resolve("secret_password_store_sync"));
        clear = reinterpret_cast<decltype(clear)>(library.resolve("secret_password_clear_sync"));
        free = reinterpret_cast<decltype(free)>(library.resolve("secret_password_free"));
    }

    bool exists() const { return lookup && store && clear && free; }
};

static const Keyring &keyring() {
    static const Keyring keyring;
    return keyring;
}

void Secrets::setFallback(const QString &file) { fallback = file; }

char *Secrets::read() {
    if (keyring().exists()) {
        if (char *found = keyring().lookup(&schema, nullptr, nullptr, "use", "sign-in", nullptr)) {
            char *copy = strdup(found);
            keyring().free(found);
            return copy;
        }
    }
    QFile file(fallback);
    return file.open(QFile::ReadOnly) ? strdup(file.readAll().constData()) : nullptr;
}

int Secrets::write(const char *secret) {
    if (!secret) {
        if (keyring().exists()) keyring().clear(&schema, nullptr, nullptr, "use", "sign-in", nullptr);
        QFile::remove(fallback);
        return 1;
    }
    if (keyring().exists()
        && keyring().store(&schema, "default", "Haoly", secret, nullptr, nullptr, "use", "sign-in", nullptr)) {
        QFile::remove(fallback);
        return 1;
    }
    QSaveFile file(fallback);
    if (!file.open(QFile::WriteOnly)) return 0;
    file.setPermissions(QFile::ReadOwner | QFile::WriteOwner);
    file.write(secret);
    return file.commit();
}
