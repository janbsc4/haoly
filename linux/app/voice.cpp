#include "voice.h"

#include <QFile>
#include <malloc.h>
#include <onnxruntime_cxx_api.h>

struct Voice::Model {
    Ort::Env env{ORT_LOGGING_LEVEL_ERROR, "haoly"};
    Ort::Session session{nullptr};

    explicit Model(const QString &file) {
        Ort::SessionOptions options;
        // Two are plenty for a sentence, and must not keep a processor busy between them.
        options.SetIntraOpNumThreads(2);
        options.AddConfigEntry("session.intra_op.allow_spinning", "0");
        options.DisableCpuMemArena();
        session = Ort::Session(env, QFile::encodeName(file).constData(), options);
    }
};

Voice::Voice(const QString &folder) : m_folder(folder) {
    // ONNX Runtime reports to Microsoft otherwise, with an ID of this computer that it keeps in ~/.cache.
    // Its own function to turn that off comes too late for the first report. Set here and not when the
    // model opens, which happens on a thread of its own.
    qputenv("ORT_DISABLE_TELEMETRY", "1");
    QFile file(folder + "/tokens.txt");
    if (!file.open(QFile::ReadOnly)) return;
    for (const QString &line : QString::fromUtf8(file.readAll()).split('\n', Qt::SkipEmptyParts)) {
        const qsizetype space = line.lastIndexOf(' ');
        const QString token = line.left(space);
        m_tokens[token] = line.mid(space + 1).toLongLong();
        if (token.size() > 1 && token.back().isDigit()) m_syllables += token.chopped(1);
    }
}

Voice::~Voice() = default;

// MARK: Reading pinyin

// Finds the syllables of a word from the longest on. Within a word, one that starts with a vowel
// has an apostrophe before it: "fāngàn" is fang and an only when written "fāng'àn".
bool Voice::split(const QString &letters, const QList<int> &tones, qsizetype from, QStringList &found) const {
    if (from == letters.size()) return true;
    // 儿 at the end: "wánr".
    if (from > 0 && letters.mid(from) == "r") {
        found += "er5";
        return true;
    }
    if (from > 0 && QString("aeo").contains(letters[from])) return false;
    for (qsizetype length = qMin<qsizetype>(6, letters.size() - from); length > 0; --length) {
        QString syllable = letters.mid(from, length);
        // The voice only knows the other reading of 谁.
        if (syllable == "shei") syllable = "shui";
        if (!m_syllables.contains(syllable)) continue;
        int tone = 5;
        for (qsizetype index = from; index < from + length; ++index) tone = qMin(tone, tones[index]);
        const QString token = syllable + QString::number(tone);
        if (!m_tokens.contains(token)) continue;
        const qsizetype before = found.size();
        found += token;
        if (split(letters, tones, from + length, found)) return true;
        found.resize(before);
    }
    return false;
}

QStringList Voice::word(const QString &letters) const {
    static const QHash<char16_t, int> marks = {{0x0304, 1}, {0x0301, 2}, {0x030C, 3}, {0x0300, 4}};
    QString plain;
    QList<int> tones;
    for (const QChar letter : letters.normalized(QString::NormalizationForm_D)) {
        if (const int tone = marks.value(letter.unicode()); tone && !plain.isEmpty()) {
            tones.last() = tone;
        } else if (letter.unicode() == 0x0308 && !plain.isEmpty()) {
            plain.back() = 'v';
        } else if (letter.isLetter()) {
            plain += letter;
            tones += 5;
        }
    }
    // A letter on its own is its name.
    static const QHash<QString, QString> names = {
        {"a", "a1"}, {"o", "o1"}, {"e", "e1"}, {"v", "yu1"}, {"i", "yi1"}, {"u", "wu1"},
        {"j", "ji1"}, {"q", "qi1"}, {"x", "xi1"}, {"y", "yi1"}, {"w", "wu1"},
    };
    if (names.contains(plain) && tones[0] == 5) return {names[plain]};
    QStringList found;
    if (split(plain, tones, 0, found)) return found;

    // Not pinyin, so a name such as Pablo. The voice also knows the sounds of other languages.
    static const QHash<QChar, QString> sounds = {
        {'c', "k"}, {'e', "ɛ"}, {'g', "ɡ"}, {'j', "h"}, {'q', "k"}, {'r', "ɾ"}, {'y', "j"}, {'h', ""},
    };
    if (plain == "jan") return {"ʒ", "a", "n"};
    found.clear();
    for (const QChar letter : std::as_const(plain)) {
        const QString sound = sounds.value(letter, letter);
        if (m_tokens.contains(sound)) found += sound;
    }
    return found;
}

QList<QStringList> Voice::sentences(const QString &pinyin) const {
    QList<QStringList> sentences(1);
    QString letters;
    const auto endWord = [&] {
        if (!letters.isEmpty()) sentences.last() += word(letters);
        letters.clear();
    };
    const QString text = pinyin.normalized(QString::NormalizationForm_C).toLower();
    for (const QChar character : text) {
        if (character.isLetter() || character.isMark()) {
            letters += character;
            continue;
        }
        endWord();
        if (sentences.last().isEmpty()) continue;
        if (QString(".!?。！？").contains(character)) {
            sentences.last() += character == '!' || character == u'！' ? "!" : character == '?' || character == u'？' ? "?" : ".";
            sentences += QStringList();
        } else if (QString(",;:/…、，；：／").contains(character) && sentences.last().last() != ",") {
            sentences.last() += ",";
        }
    }
    endWord();
    if (sentences.last().isEmpty()) {
        sentences.removeLast();
    } else {
        // Without an end, short words come out cut off.
        sentences.last() += ".";
    }

    // Of several third tones in a row, only the last one is said as such.
    for (QStringList &sentence : sentences) {
        for (qsizetype index = 0; index + 1 < sentence.size(); ++index) {
            const auto isThird = [](const QString &token) { return token.size() > 1 && token.back() == '3'; };
            if (isThird(sentence[index]) && isThird(sentence[index + 1])) sentence[index].back() = '2';
        }
    }
    return sentences;
}

// MARK: Speaking

void Voice::prepare() {
    if (m_model) return;
    try {
        m_model = std::make_unique<Model>(m_folder + "/voice.onnx");
        // Opening it takes 50 MB more than keeping it open does. Give them back.
        malloc_trim(0);
    } catch (const Ort::Exception &problem) {
        qWarning("The voice cannot be opened: %s", problem.what());
    }
}

std::vector<float> Voice::say(const QStringList &sentence, float slowness) {
    prepare();
    if (!m_model) return {};
    std::vector<int64_t> syllables;
    for (const QString &token : sentence) syllables.push_back(m_tokens.value(token));
    try {
        const auto memory = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
        const std::array<int64_t, 2> shape = {1, int64_t(syllables.size())};
        const std::array<int64_t, 1> one = {1};
        const std::array<Ort::Value, 2> inputs = {
            Ort::Value::CreateTensor<int64_t>(memory, syllables.data(), syllables.size(), shape.data(), shape.size()),
            Ort::Value::CreateTensor<float>(memory, &slowness, 1, one.data(), one.size()),
        };
        const char *const names[] = {"syllables", "slowness"}, *const outputs[] = {"samples"};
        const auto answer = m_model->session.Run({}, names, inputs.data(), inputs.size(), outputs, 1);
        const float *samples = answer[0].GetTensorData<float>();
        std::vector<float> sound(samples, samples + answer[0].GetTensorTypeAndShapeInfo().GetElementCount());
        // Now and then it is louder than a loudspeaker can be.
        float loudest = 0.95f;
        for (const float sample : sound) loudest = std::max(loudest, std::abs(sample));
        for (float &sample : sound) sample *= 0.95f / loudest;
        return sound;
    } catch (const Ort::Exception &problem) {
        qWarning("The voice failed: %s", problem.what());
        return {};
    }
}
