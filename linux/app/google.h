#pragma once
#include <QJsonObject>
#include <QObject>
#include <functional>

// Asks Google who the learner is, in their own browser. Google's page answers at an address of
// the app's own kind, com.googleusercontent.apps.…:/oauth2redirect, as in the Mac app, so the
// desktop has to know for a moment that such addresses belong to Haoly:
// https://developers.google.com/identity/protocols/oauth2/native-app
class Google : public QObject {
    Q_OBJECT

public:
    static Google &get();
    static bool isAnswer(const QString &argument);

    // `done` gets what the core needs to finish: "code", "verifier" and "redirect". It is not
    // called if the learner closes the page.
    using Done = std::function<void(const QJsonObject &)>;
    void ask(const QString &clientId, QObject *receiver, Done done);
    // The address the browser opened with Haoly.
    void answer(const QString &address);

private:
    QString m_state;
    QJsonObject m_result;
    Done m_done;
};
