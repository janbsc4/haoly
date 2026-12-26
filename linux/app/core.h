#pragma once
#include <QHash>
#include <QJsonArray>
#include <QJsonObject>
#include <QObject>
#include <functional>

// The shared Swift core and what it ships with: the state of the study session, and the cards,
// packs and copy exported from the web app.
class Core : public QObject {
    Q_OBJECT

public:
    explicit Core(QObject *parent = nullptr) : QObject(parent) {}

    // False when the cards are missing.
    bool start(const QString &resources, const QString &data, const QString &locale);

    // Runs a command that answers with something of its own.
    QJsonObject ask(const char *command, const QJsonObject &arguments = {});
    // Runs a command that changes the state, and tells everyone.
    void act(const char *command, const QJsonObject &arguments = {});
    // Starts something slow. `done` is not called if `receiver` is gone by then.
    using Done = std::function<void(const QJsonObject &)>;
    void request(const char *command, const QJsonObject &arguments, QObject *receiver, Done done);

    const QJsonObject &state() const { return m_state; }
    QJsonObject session() const { return m_state["session"].toObject(); }
    QJsonObject account() const { return m_state["account"].toObject(); }

    QString locale() const { return m_locale; }
    void setLocale(const QString &locale);

    // Copy from the web app by its path, such as "decisions.missed".
    QJsonValue copy(const QString &path) const;
    QString text(const QString &path) const;
    // With its {placeholders} filled in.
    QString text(const QString &path, const QHash<QString, QString> &values) const;
    // A label that goes with a number: "3 kept in Study".
    QString counted(const QString &path, int count) const;
    // Copy that only this app has.
    QString both(const char *es, const char *en) const;
    // The language on screen of something that comes in both.
    QJsonValue localized(const QJsonValue &value) const { return value[m_locale]; }

    QJsonObject card(const QString &id) const { return m_cards.value(id); }
    QJsonObject pack(const QString &id) const { return m_packs.value(id); }
    const QStringList &packIds() const { return m_packIds; }
    // Where the pictures are.
    QString content() const { return m_state["content"].toString(); }

signals:
    // Something else may have to be shown.
    void changed();

private:
    QJsonObject m_state;
    QJsonObject m_strings;
    QString m_locale;
    QHash<QString, QJsonObject> m_cards;
    QHash<QString, QJsonObject> m_packs;
    QStringList m_packIds;
};
