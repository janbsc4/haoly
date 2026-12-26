#pragma once
#include <QJsonObject>
#include <QWidget>

// Chinese with each character's pinyin centered above it, which no text widget can do.
class Hanzi : public QWidget {
    Q_OBJECT

public:
    // `chinese` has "hanzi", "pinyin" and "readings" as in library.json. The characters are `scale`
    // times as large as the desktop's text.
    Hanzi(const QJsonObject &chinese, qreal scale, bool showsPinyin, Qt::Alignment alignment = Qt::AlignLeft);

    // Whether the pinyin does not line up with the characters, so that it needs a line of its own.
    static bool needsPinyinLine(const QJsonObject &chinese) { return !chinese["readings"].isArray(); }

    bool hasHeightForWidth() const override { return true; }
    int heightForWidth(int width) const override;
    QSize sizeHint() const override;
    QSize minimumSizeHint() const override;

protected:
    void paintEvent(QPaintEvent *event) override;
    void contextMenuEvent(QContextMenuEvent *event) override;

private:
    // A character with the punctuation that must not start a line, or a word in Latin letters.
    struct Cluster {
        QString text;
        QString reading;
        bool isName = false;
        qreal characterWidth = 0;
        qreal textWidth = 0;
        qreal readingWidth = 0;
        qreal before() const { return qMax(0.0, (readingWidth - characterWidth) / 2); }
        qreal width() const { return before() + qMax(textWidth, characterWidth + before()); }
    };
    using Lines = QList<QList<Cluster>>;

    static qreal width(const QList<Cluster> &line);
    Lines filled(qreal width) const;
    // As few lines as fit, about equally long, so that no character ends up alone.
    Lines lines(qreal width) const;
    qreal lineHeight() const;
    qreal lineGap() const;

    QString m_text;
    QList<Cluster> m_clusters;
    QFont m_font;
    QFont m_readingFont;
    bool m_hasReadings;
    Qt::Alignment m_alignment;
};
