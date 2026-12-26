#pragma once
#include <QHash>
#include <QSet>
#include <QString>
#include <QStringList>
#include <memory>
#include <vector>

// The Chinese voice that comes with the app, which linux/package/voice.py makes. It reads pinyin
// rather than characters, so it says exactly the reading that a card teaches.
class Voice {
public:
    static constexpr int samplesPerSecond = 16000;

    // `folder` holds voice.onnx and tokens.txt.
    explicit Voice(const QString &folder);
    ~Voice();

    // Pinyin as the voice wants it, a list for each sentence: "Nǐ hǎo! Wǒ hěn hǎo." is
    // {"ni2", "hao3", "!"} and {"wo2", "hen2", "hao3", "."}.
    QList<QStringList> sentences(const QString &pinyin) const;
    // Takes about a second the first time, to open the model. Empty if that fails.
    std::vector<float> say(const QStringList &sentence, float slowness);
    void prepare();

private:
    QStringList word(const QString &letters) const;
    bool split(const QString &letters, const QList<int> &tones, qsizetype from, QStringList &found) const;

    struct Model;
    std::unique_ptr<Model> m_model;
    QString m_folder;
    QHash<QString, qint64> m_tokens;
    // Without their tones.
    QSet<QString> m_syllables;
};
