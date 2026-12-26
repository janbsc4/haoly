#pragma once
#include <QString>

// Keeps the one secret that signs the learner in again after a restart: in the desktop's keyring
// (KWallet, GNOME Keyring, KeePassXC), or without one in a file only they can read.
// Called from Swift's threads.
namespace Secrets {
void setFallback(const QString &file);
char *read();
int write(const char *secret);
}
