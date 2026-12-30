#include "speech.h"

#include <QFile>
#include <QLibrary>
#include <QSettings>
#include <algorithm>

// From PulseAudio's simple.h and sample.h. PipeWire desktops have it as well. The library is loaded
// only if the system has it.
struct PulseStream;
struct PulseFormat {
    int format;
    uint32_t rate;
    uint8_t channels;
};
struct PulseBuffer {
    uint32_t most, wanted, before, least, fragment;
};
static constexpr int playback = 1, float32 = 5;

struct Pulse {
    PulseStream *(*open)(const char *, const char *, int, const char *, const char *, const PulseFormat *,
                         const void *, const PulseBuffer *, int *) = nullptr;
    int (*write)(PulseStream *, const void *, size_t, int *) = nullptr;
    int (*drain)(PulseStream *, int *) = nullptr;
    int (*flush)(PulseStream *, int *) = nullptr;
    void (*close)(PulseStream *) = nullptr;

    Pulse() {
        QLibrary library("pulse-simple", 0);
        const auto load = [&library](auto &function, const char *name) {
            function = reinterpret_cast<std::remove_reference_t<decltype(function)>>(library.resolve(name));
            return function != nullptr;
        };
        if (!library.load() || !load(write, "pa_simple_write") || !load(drain, "pa_simple_drain")
            || !load(flush, "pa_simple_flush") || !load(close, "pa_simple_free") || !load(open, "pa_simple_new")) {
            open = nullptr;
            qWarning("There is no sound: %s", qUtf8Printable(library.errorString()));
        }
    }
};

Speech::Speech(const QString &folder) : m_voice(folder), m_isSilent(folder.isEmpty()) {
    m_isMuted = QSettings().value("muted").toBool();
    m_worker.moveToThread(&m_thread);
    m_thread.start(QThread::LowPriority);
    // Ready by the time of the first card.
    if (!m_isSilent && !m_isMuted) QMetaObject::invokeMethod(&m_worker, [this] { m_voice.prepare(); });
}

Speech::~Speech() {
    stop();
    m_thread.quit();
    m_thread.wait();
}

void Speech::setMuted(bool muted) {
    m_isMuted = muted;
    QSettings().setValue("muted", muted);
    if (muted) stop();
}

void Speech::say(const QString &pinyin, bool slowly) {
    stop();
    if (m_isMuted || m_isSilent) return;
    QMetaObject::invokeMethod(&m_worker, [this, pinyin, slowly, turn = m_turn.load()] {
        for (const QStringList &sentence : m_voice.sentences(pinyin)) {
            if (turn != m_turn) return;
            play(m_voice.say(sentence, slowly ? 1.6f : 1.1f), turn);
        }
    });
}

void Speech::playFile(const QString &path) {
    stop();
    if (m_isMuted || m_isSilent) return;
    QMetaObject::invokeMethod(&m_worker, [this, path, turn = m_turn.load()] {
        QFile file(path);
        static constexpr int header = 44;
        if (!file.open(QFile::ReadOnly) || file.size() <= header || !file.seek(header)) return;
        std::vector<int16_t> levels(size_t(file.size() - header) / sizeof(int16_t));
        file.read(reinterpret_cast<char *>(levels.data()), qint64(levels.size() * sizeof(int16_t)));
        std::vector<float> samples(levels.size());
        std::ranges::transform(levels, samples.begin(), [](int16_t level) { return level / 32768.0f; });
        play(samples, turn);
    });
}

void Speech::play(const std::vector<float> &samples, int turn) {
    static const Pulse pulse;
    if (!pulse.open || samples.empty()) return;
    static constexpr PulseFormat format = {float32, Voice::samplesPerSecond, 1};
    // A fifth of a second ahead and no more, to stop when something else has to be said.
    static constexpr PulseBuffer buffer = {UINT32_MAX, Voice::samplesPerSecond / 5 * sizeof(float), UINT32_MAX, UINT32_MAX, UINT32_MAX};
    PulseStream *stream = pulse.open(nullptr, "Haoly", playback, nullptr, "Haoly", &format, nullptr, &buffer, nullptr);
    if (!stream) return;
    static constexpr size_t piece = Voice::samplesPerSecond / 20;
    for (size_t done = 0; done < samples.size() && turn == m_turn; done += piece) {
        pulse.write(stream, samples.data() + done, qMin(piece, samples.size() - done) * sizeof(float), nullptr);
    }
    if (turn == m_turn) {
        pulse.drain(stream, nullptr);
    } else {
        pulse.flush(stream, nullptr);
    }
    pulse.close(stream);
}
