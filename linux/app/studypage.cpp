#include <QBoxLayout>
#include <QLabel>
#include <QProgressBar>
#include <QPushButton>
#include <QToolButton>

#include "hanzi.h"
#include "look.h"
#include "pages.h"

StudyPage::StudyPage(Core &core, Speech &speech, Navigator &navigator)
    : m_core(core), m_speech(speech), m_navigator(navigator), m_layout(Look::column(this, 760)) {
    // The keyboard is here, not on a button, so that Space always answers the card.
    setFocusPolicy(Qt::StrongFocus);
}

QString StudyPage::title(const Core &core, const QString &choice) {
    const QJsonObject session = core.session();
    if (choice == "missed") return core.text("decisions.missed");
    if (choice == "secondary") {
        return core.text(session["isMastered"].toBool() ? "decisions.moveToStudy" : "decisions.moveToMastered");
    }
    return core.text("decisions." + session["primary"].toString());
}

void StudyPage::refresh() {
    // Everything that this page shows.
    QJsonObject shown = m_core.session();
    shown["pinyin"] = property("showsPinyin").toBool();
    shown["muted"] = m_speech.isMuted();
    // Pictures and names are drawn for light or dark paper.
    shown["paper"] = palette().color(QPalette::Base).name();
    shown["failed"] = m_core.state()["savingFailed"];
    if (shown["card"].isNull() || shown["card"].isUndefined()) {
        shown["filter"] = m_core.state()["query"].toString() + m_core.state()["topic"].toString()
            + m_core.state()["kind"].toString();
        shown["counts"] = m_core.state()["counts"];
        shown["suggested"] = m_core.state()["suggestedPack"];
    }
    if (shown == m_shown) return;
    m_shown = shown;

    setUpdatesEnabled(false);
    Look::clear(m_layout);
    if (shown["failed"].toBool()) {
        m_layout->addWidget(Look::colored(Look::label(m_core.text("storageWarning")), Look::Wrong));
    }
    if (shown["card"].isString()) {
        showCard(shown);
    } else {
        showEnd(shown);
    }
    setUpdatesEnabled(true);
}

// MARK: The card

void StudyPage::showCard(const QJsonObject &session) {
    const QJsonObject card = m_core.card(session["card"].toString());
    const int index = session["index"].toInt() + 1, total = session["total"].toInt();

    // In line with the card, whose shadow takes some room.
    const QMargins sides(Look::Sheet::shadow, 0, Look::Sheet::shadow, 0);
    auto *header = new QHBoxLayout;
    header->setContentsMargins(sides);
    header->addWidget(Look::quiet(Look::label(m_core.text(
        "progressTemplate", {{"index", QString::number(index)}, {"total", QString::number(total)}}
    ))));
    const QString direction = session["direction"].toString();
    QLabel *asked = Look::quiet(Look::label(m_core.text(
        direction == "concept" ? "concept" : direction == "hanzi-meaning" ? "toMeaning" : "toHanzi"
    )));
    asked->setAlignment(Qt::AlignRight);
    header->addWidget(asked);
    m_layout->addLayout(header);
    auto *progress = new QProgressBar;
    progress->setRange(0, total);
    progress->setValue(index);
    progress->setTextVisible(false);
    auto *track = new QHBoxLayout;
    track->setContentsMargins(sides);
    track->addWidget(progress);
    m_layout->addLayout(track);

    auto *sheet = new Look::Sheet(Look::Sheet::Card);
    // Long answers scroll in a small window.
    QBoxLayout *column = Look::scrollingColumn(sheet, 660);
    column->setContentsMargins(24, 24, 24, 24);
    if (session["isRevealed"].toBool()) {
        showBack(column, card, session);
    } else {
        showFront(column, card, session);
    }
    m_layout->addWidget(sheet, 1);

    auto *answers = new QHBoxLayout;
    answers->setContentsMargins(sides);
    if (!session["isRevealed"].toBool()) {
        if (session["offersSkip"].toBool()) {
            answers->addWidget(button(m_core.text("skip"), "3", false, &StudyPage::skipped));
        }
        answers->addWidget(button(m_core.text("reveal"), m_core.text("spaceKey"), true, &StudyPage::revealed));
    } else {
        if (session["offersMissed"].toBool()) answers->addWidget(answer("missed", "1", false));
        answers->addWidget(answer("secondary", "2", false));
        answers->addWidget(answer("primary", m_core.text("spaceKey"), true));
    }
    m_layout->addLayout(answers);
}

static QLabel *eyebrow(const QString &text) { return Look::quiet(Look::label(text, 0.9)); }

static void addPinyinLine(QBoxLayout *column, const QJsonObject &chinese, qreal scale, Qt::Alignment alignment) {
    if (!Hanzi::needsPinyinLine(chinese)) return;
    QLabel *pinyin = Look::label(chinese["pinyin"].toObject(), scale, QFont::Medium);
    pinyin->setAlignment(alignment);
    column->addWidget(Look::colored(pinyin, Look::Pinyin));
}

void StudyPage::showFront(QBoxLayout *column, const QJsonObject &card, const QJsonObject &session) {
    column->addStretch();
    column->addWidget(Look::centered(eyebrow(
        m_core.text(session["isReview"].toBool() ? "reviewEyebrow" : "promptEyebrow")
    )));
    if (session["direction"].toString() == "hanzi-meaning") {
        const QJsonObject word = card["word"].toObject();
        const bool showsPinyin = session["pinyin"].toBool();
        const qsizetype length = word["hanzi"]["text"].toString().size();
        column->addWidget(new Hanzi(word, length <= 4 ? 8 : length <= 10 ? 5.4 : 3.8, showsPinyin, Qt::AlignHCenter));
        if (showsPinyin) addPinyinLine(column, word, 1.7, Qt::AlignCenter);
    } else {
        const QJsonObject meaning = m_core.localized(card["meaning"]).toObject();
        const qsizetype length = meaning["text"].toString().size();
        column->addWidget(Look::centered(
            Look::label(meaning, length <= 28 ? 3 : length <= 70 ? 2.2 : 1.8, QFont::DemiBold)
        ));
    }
    column->addStretch();
}

void StudyPage::showBack(QBoxLayout *column, const QJsonObject &card, const QJsonObject &session) {
    const QJsonObject word = card["word"].toObject(), example = card["example"].toObject();
    const QJsonObject meaning = m_core.localized(card["meaning"]).toObject();
    const QJsonObject explanation = m_core.localized(card["explanation"]).toObject();
    const bool isConcept = card["kind"].toString() == "concepto";
    const QString hanzi = word["hanzi"]["text"].toString();

    column->addStretch(1);
    if (isConcept) {
        column->addWidget(Look::quiet(Look::label(meaning, 1.2)));
        column->addWidget(Look::label(explanation, 1.6, QFont::DemiBold));
    } else {
        auto *top = new QHBoxLayout;
        const qsizetype length = hanzi.size();
        auto *characters = new Hanzi(word, length <= 4 ? 6 : length <= 10 ? 4.4 : 3.2, true);
        // No wider than the word, so that the button stays beside it.
        characters->setMaximumWidth(characters->sizeHint().width());
        top->addWidget(characters, 1000);
        if (!session["muted"].toBool()) {
            auto *speak = new QToolButton;
            speak->setIcon(Look::icon("audio-volume-high"));
            speak->setIconSize(QSize(22, 22));
            speak->setAutoRaise(true);
            speak->setFocusPolicy(Qt::NoFocus);
            speak->setText(m_core.text("speak"));
            speak->setToolTip(speak->text());
            connect(speak, &QToolButton::clicked, this, [this, pinyin = word["pinyin"]["text"].toString()] {
                m_speech.say(pinyin);
            });
            top->addWidget(speak);
        }
        top->addStretch(1);
        if (card["hasPicture"].toBool()) {
            auto *picture = new QLabel;
            picture->setPixmap(Look::picture(m_core.content(), card["id"].toString(), 104, devicePixelRatioF()));
            top->addWidget(picture);
        }
        column->addLayout(top);
        addPinyinLine(column, word, 1.4, Qt::AlignLeft);
        column->addWidget(Look::label(meaning, 1.8, QFont::DemiBold));
        column->addWidget(Look::quiet(Look::label(explanation, 1.1)));
    }

    // The example of many phrases is the phrase again. A concept's is the only Chinese on its card.
    const auto letters = [](QString text) { return text.removeIf([](QChar c) { return !c.isLetterOrNumber(); }); };
    const QString sentence = letters(example["hanzi"]["text"].toString());
    if (!sentence.isEmpty() && (isConcept || sentence != letters(hanzi))) {
        auto *sheet = new Look::Sheet(Look::Sheet::Example);
        auto *inside = new QVBoxLayout(sheet);
        inside->setContentsMargins(18, 14, 18, 14);
        inside->addWidget(eyebrow(m_core.text("example")));
        inside->addWidget(new Hanzi(example, 2, true));
        addPinyinLine(inside, example, 1.1, Qt::AlignLeft);
        inside->addWidget(Look::quiet(Look::label(m_core.localized(card["exampleMeaning"]).toObject(), 1.1)));
        column->addWidget(sheet);
    }
    column->addStretch(2);
    const QString pack = m_core.localized(m_core.pack(card["packId"].toString())["title"]).toString();
    column->addWidget(eyebrow(card["id"].toString() + " · " + pack));
}

QPushButton *StudyPage::button(const QString &text, const QString &key, bool isMain, void (StudyPage::*pressed)()) {
    QPushButton *button = isMain ? Look::mainButton(text) : new QPushButton(text);
    button->setToolTip(text + " (" + key + ")");
    button->setMinimumHeight(button->sizeHint().height() * 5 / 4);
    button->setFocusPolicy(Qt::TabFocus);
    if (pressed) connect(button, &QPushButton::clicked, this, pressed);
    return button;
}

QPushButton *StudyPage::answer(const QString &choice, const QString &key, bool isMain) {
    QPushButton *result = button(title(m_core, choice), key, isMain, nullptr);
    connect(result, &QPushButton::clicked, this, [this, choice] { emit chosen(choice); });
    return result;
}

// MARK: Without a card

void StudyPage::showEnd(const QJsonObject &session) {
    const QString view = session["view"].toString();
    const int remaining = m_core.state()["counts"]["study"].toInt();
    auto *buttons = new QHBoxLayout;
    buttons->addStretch();
    const auto add = [&](const QString &text, bool isMain, auto pressed) {
        QPushButton *button = isMain ? Look::mainButton(text) : new QPushButton(text);
        connect(button, &QPushButton::clicked, this, pressed);
        buttons->addWidget(button);
    };
    const auto open = [this](const char *screen) { return [this, screen] { m_navigator.open(screen); }; };
    const auto say = [this](const QString &text, qreal scale = 1, QFont::Weight weight = QFont::Normal) {
        QLabel *label = Look::centered(Look::label(text, scale, weight));
        m_layout->addWidget(label);
        return label;
    };

    m_layout->addStretch();
    if (session["total"].toInt() > 0) {
        Look::quiet(say(m_core.text("summary.eyebrow")));
        say(m_core.text("summary.titles." + view), 2, QFont::DemiBold);
        const int kept = session["kept"].toInt(), moved = session["moved"].toInt();
        QStringList results;
        if (view == "study") {
            results = {m_core.counted("summary.keptInStudy", kept), m_core.counted("summary.movedToMastered", moved)};
            for (const char *name : {"reviewed", "skipped"}) {
                if (const int count = session[QLatin1String(name)].toInt()) {
                    results += m_core.counted(QString("summary.") + name, count);
                }
            }
        } else if (view == "mastered") {
            results = {m_core.counted("summary.stayedMastered", kept), m_core.counted("summary.movedToStudy", moved)};
        } else {
            results = {m_core.counted("summary.practiced", kept + moved)};
        }
        say(results.join('\n'), 1.1);
        if (view == "study" && remaining > 0) {
            Look::quiet(say(m_core.counted("summary.remaining", remaining) + '.'));
        }
        const QString suggested = m_core.state()["suggestedPack"].toString();
        if (view == "study" && !suggested.isEmpty()) {
            const QJsonObject pack = m_core.pack(suggested);
            auto *picture = new QLabel;
            picture->setPixmap(Look::envelope(pack, m_core.content(), 84, false, devicePixelRatioF()));
            m_layout->addWidget(Look::centered(picture));
            Look::quiet(say(m_core.text("summary.suggestion")));
            say(m_core.localized(pack["description"]).toString());
            add(m_core.localized(pack["confirmOpen"]).toString(), false, [this, suggested] {
                m_navigator.openPack(suggested);
            });
        }
        if (view == "study") {
            add(m_core.text("empty.viewMastered"), false, open("mastered"));
        } else {
            add(m_core.text("goToStudy"), false, open("study"));
        }
        if (view != "study" || remaining > 0) {
            add(m_core.text("summary.restarts." + view), true, [this] { m_core.act("restart"); });
        }
    } else if (!session["filter"].toString().isEmpty()) {
        say(m_core.text("empty.filtered"), 1.5, QFont::DemiBold);
        add(m_core.text("filters.clear"), true, [this] { m_core.act("filter"); });
    } else {
        say(m_core.text("empty." + view + ".title"), 1.5, QFont::DemiBold);
        const QString body = m_core.copy("empty." + view).toObject()["body"].toString();
        if (!body.isEmpty()) Look::quiet(say(body));
        if (view == "study") {
            add(m_core.text("empty.viewMastered"), false, open("mastered"));
            add(m_core.text("packs.button"), true, open("packs"));
        } else {
            add(m_core.text("goToStudy"), true, open("study"));
        }
    }
    buttons->addStretch();
    m_layout->addLayout(buttons);
    m_layout->addStretch();
}
