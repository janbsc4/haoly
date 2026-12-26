#include "speech.h"

#include <QLibrary>
#include <QSettings>

// From libspeechd.h. The library is loaded only if the system has it.
struct SPDVoice {
    char *name;
    char *language;
    char *variant;
};
static constexpr int singleThreaded = 0;
static constexpr int textPriority = 3;

static struct {
    SPDConnection *(*open)(const char *, const char *, const char *, int);
    void (*close)(SPDConnection *);
    int (*say)(SPDConnection *, int, const char *);
    int (*cancel)(SPDConnection *);
    int (*setRate)(SPDConnection *, int);
    int (*setModule)(SPDConnection *, const char *);
    int (*setLanguage)(SPDConnection *, const char *);
    int (*setVoice)(SPDConnection *, const char *);
    char **(*modules)(SPDConnection *);
    void (*freeModules)(char **);
    SPDVoice **(*voices)(SPDConnection *);
    void (*freeVoices)(SPDVoice **);
} spd;

static bool loadLibrary() {
    QLibrary library("speechd", 2);
    const auto load = [&library](auto &function, const char *name) {
        function = reinterpret_cast<std::remove_reference_t<decltype(function)>>(library.resolve(name));
        return function != nullptr;
    };
    return library.load() && load(spd.open, "spd_open") && load(spd.close, "spd_close") && load(spd.say, "spd_say")
        && load(spd.cancel, "spd_cancel") && load(spd.setRate, "spd_set_voice_rate")
        && load(spd.setModule, "spd_set_output_module") && load(spd.setLanguage, "spd_set_language")
        && load(spd.setVoice, "spd_set_synthesis_voice") && load(spd.modules, "spd_list_modules")
        && load(spd.freeModules, "free_spd_modules") && load(spd.voices, "spd_list_synthesis_voices")
        && load(spd.freeVoices, "free_spd_voices");
}

// Mandarin only: the cards teach its tones.
static bool isMandarin(const QString &language) {
    const QString code = language.toLower();
    return code.startsWith("zh") ? !code.contains("yue") && !code.contains("hk") : code.startsWith("cmn");
}

static QList<Speech::Voice> findVoices(SPDConnection *connection) {
    QList<Speech::Voice> natural, robotic;
    char **modules = spd.modules(connection);
    for (char **module = modules; module && *module; ++module) {
        spd.setModule(connection, *module);
        SPDVoice **voices = spd.voices(connection);
        const QString name = QString::fromUtf8(*module);
        for (SPDVoice **voice = voices; voice && *voice; ++voice) {
            const QString title = QString::fromUtf8((*voice)->name);
            // eSpeak lists every voice once more for each of its hundred timbres, as "Voice+Timbre",
            // and one that reads Latin letters as pinyin.
            if (!isMandarin((*voice)->language) || title.contains('+') || title.contains("latin as Pinyin")) continue;
            (name.startsWith("espeak") ? robotic : natural).append({name + '|' + title, title + " · " + name});
        }
        if (voices) spd.freeVoices(voices);
    }
    if (modules) spd.freeModules(modules);
    return natural + robotic;
}

Speech::Speech(bool isSilent) {
    const QSettings settings;
    m_isMuted = settings.value("muted").toBool();
    m_voice = settings.value("voice").toString();
    m_worker.moveToThread(&m_thread);
    m_thread.start();
    if (isSilent) return;
    QMetaObject::invokeMethod(&m_worker, [this, wanted = m_voice] {
        const bool isInstalled = loadLibrary();
        // The first app to call starts the speech service, which may turn away the next until it is up.
        for (int attempt = 0; isInstalled && !m_connection && attempt < 3; ++attempt) {
            if (attempt > 0) QThread::msleep(700);
            m_connection = spd.open("haoly", "main", nullptr, singleThreaded);
        }
        const QList<Voice> voices = m_connection ? findVoices(m_connection) : QList<Voice>();
        if (m_connection) spd.setLanguage(m_connection, "zh");
        QMetaObject::invokeMethod(this, [this, voices, wanted] {
            m_voices = voices;
            m_hasLooked = true;
            use(wanted);
            emit voicesFound();
        });
    });
}

Speech::~Speech() {
    QMetaObject::invokeMethod(&m_worker, [this] {
        if (m_connection) spd.close(m_connection);
    });
    m_thread.quit();
    m_thread.wait();
}

void Speech::use(const QString &id) {
    if (m_voices.isEmpty()) return;
    QString chosen = m_voices.first().id;
    for (const Voice &voice : std::as_const(m_voices)) {
        if (voice.id == id) chosen = id;
    }
    QMetaObject::invokeMethod(&m_worker, [this, chosen] {
        spd.setModule(m_connection, chosen.section('|', 0, 0).toUtf8());
        spd.setVoice(m_connection, chosen.section('|', 1).toUtf8());
    });
}

void Speech::setVoice(const QString &id) {
    m_voice = id;
    QSettings().setValue("voice", id);
    use(id);
    say("你好，很高兴认识你。");
}

void Speech::setMuted(bool muted) {
    m_isMuted = muted;
    QSettings().setValue("muted", muted);
    if (muted) stop();
}

void Speech::say(const QString &text, bool slowly) {
    if (m_isMuted) return;
    QMetaObject::invokeMethod(&m_worker, [this, text, slowly] {
        if (!m_connection) return;
        spd.cancel(m_connection);
        spd.setRate(m_connection, slowly ? -60 : -10);
        spd.say(m_connection, textPriority, text.toUtf8());
    });
}

void Speech::stop() {
    QMetaObject::invokeMethod(&m_worker, [this] {
        if (m_connection) spd.cancel(m_connection);
    });
}
