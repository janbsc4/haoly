#pragma once
#include <QList>
#include <QObject>
#include <QThread>

struct SPDConnection;

// Reads Chinese aloud through Speech Dispatcher, the speech service of Linux desktops. It has a
// thread of its own, because the first word can have to wait for the service to start.
class Speech : public QObject {
    Q_OBJECT

public:
    struct Voice {
        // The module and the voice's own name, such as "espeak-ng|Chinese (Mandarin)".
        QString id;
        QString name;
    };

    // A silent one never looks for voices, so it says nothing.
    explicit Speech(bool isSilent = false);
    ~Speech() override;

    bool isMuted() const { return m_isMuted; }
    void setMuted(bool muted);
    // Empty uses the best voice there is.
    QString voice() const { return m_voice; }
    void setVoice(const QString &id);
    const QList<Voice> &voices() const { return m_voices; }
    // Whether it has looked for voices and there is none.
    bool hasNoVoice() const { return m_hasLooked && m_voices.isEmpty(); }

    void say(const QString &text, bool slowly = false);
    void stop();

signals:
    // Also when there are none.
    void voicesFound();

private:
    void use(const QString &id);

    QThread m_thread;
    QObject m_worker;
    // Only touched on the worker's thread.
    SPDConnection *m_connection = nullptr;

    QList<Voice> m_voices;
    QString m_voice;
    bool m_hasLooked = false;
    bool m_isMuted = false;
};
