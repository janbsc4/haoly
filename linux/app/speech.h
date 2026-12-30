#pragma once
#include <QObject>
#include <QThread>
#include <atomic>

#include "voice.h"

// Reads Chinese aloud with the app's own voice. It has a thread of its own, because a sentence
// takes a moment to prepare and then as long as it sounds.
class Speech : public QObject {
    Q_OBJECT

public:
    // `folder` is where the voice is. Without one it says nothing.
    explicit Speech(const QString &folder);
    ~Speech() override;

    bool isMuted() const { return m_isMuted; }
    void setMuted(bool muted);

    // Takes pinyin, and interrupts whatever it was saying.
    void say(const QString &pinyin, bool slowly = false);
    // Plays 16-bit mono sound in the voice's own rate, which is what the core brings.
    void playFile(const QString &path);
    void stop() { ++m_turn; }

private:
    void play(const std::vector<float> &samples, int turn);

    QThread m_thread;
    QObject m_worker;
    Voice m_voice;
    bool m_isSilent;
    bool m_isMuted = false;
    // Goes up when what is being said no longer matters.
    std::atomic<int> m_turn = 0;
};
