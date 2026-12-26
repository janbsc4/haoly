#include "core.h"

#include <QCryptographicHash>
#include <QFile>
#include <QJsonDocument>
#include <QPointer>
#include <QSocketNotifier>
#include <cstdlib>

#include "haoly.h"
#include "secrets.h"

static Core *core = nullptr;

struct Request {
    QPointer<QObject> receiver;
    Core::Done done;
};
static QHash<int, Request> requests;

static QByteArray json(const QJsonObject &object) { return QJsonDocument(object).toJson(QJsonDocument::Compact); }

static void changed() {
    // Swift calls this in the middle of its own work.
    QMetaObject::invokeMethod(core, [] { core->act("state"); }, Qt::QueuedConnection);
}

static void reply(int id, const char *text) {
    const Request request = requests.take(id);
    const QJsonObject answer = QJsonDocument::fromJson(text).object();
    QMetaObject::invokeMethod(core, [request, answer] {
        core->act("state");
        if (request.receiver) request.done(answer);
    }, Qt::QueuedConnection);
}

static void sha256(const uint8_t *bytes, size_t count, uint8_t digest[32]) {
    const QByteArrayView data(reinterpret_cast<const char *>(bytes), qsizetype(count));
    memcpy(digest, QCryptographicHash::hash(data, QCryptographicHash::Sha256).constData(), 32);
}

bool Core::start(const QString &resources, const QString &data, const QString &locale) {
    core = this;
    m_locale = locale;
    Secrets::setFallback(data + "/sign-in");
    static const haoly_host host = {::changed, reply, sha256, Secrets::read, Secrets::write};
    const int descriptor = haoly_start(qUtf8Printable(resources), qUtf8Printable(data), qUtf8Printable(locale), &host);
    if (descriptor < 0) return false;
    auto *notifier = new QSocketNotifier(descriptor, QSocketNotifier::Read, this);
    connect(notifier, &QSocketNotifier::activated, this, [] { haoly_run_pending(); });
    m_state = ask("state");

    QFile file(content() + "/library.json");
    if (!file.open(QFile::ReadOnly)) return false;
    const QJsonObject library = QJsonDocument::fromJson(file.readAll()).object();
    m_strings = library["strings"].toObject();
    for (const QJsonValue card : library["cards"].toArray()) m_cards[card["id"].toString()] = card.toObject();
    for (const QJsonValue pack : library["packs"].toArray()) {
        m_packIds += pack["id"].toString();
        m_packs[m_packIds.last()] = pack.toObject();
    }
    return true;
}

QJsonObject Core::ask(const char *command, const QJsonObject &arguments) {
    char *answer = haoly_call(command, json(arguments).constData());
    const QJsonObject result = QJsonDocument::fromJson(answer).object();
    free(answer);
    return result;
}

void Core::act(const char *command, const QJsonObject &arguments) {
    m_state = ask(command, arguments);
    emit changed();
}

void Core::request(const char *command, const QJsonObject &arguments, QObject *receiver, Done done) {
    static int last = 0;
    requests[++last] = {receiver, std::move(done)};
    haoly_request(last, command, json(arguments).constData());
}

void Core::setLocale(const QString &locale) {
    m_locale = locale;
    act("locale", {{"locale", locale}});
}

QJsonValue Core::copy(const QString &path) const {
    QJsonValue value = m_strings[m_locale];
    for (const QString &key : path.split('.')) value = value[key];
    if (value.isUndefined()) qWarning("There is no copy called %s", qUtf8Printable(path));
    return value;
}

QString Core::text(const QString &path) const { return copy(path).toString(); }

QString Core::text(const QString &path, const QHash<QString, QString> &values) const {
    QString result = text(path);
    for (auto [name, value] : values.asKeyValueRange()) result.replace('{' + name + '}', value);
    return result;
}

QString Core::counted(const QString &path, int count) const {
    const QString label = copy(path)[count == 1 ? "one" : "other"].toString();
    const QString number = QString::number(count);
    return label.contains("{count}") ? QString(label).replace("{count}", number) : number + ' ' + label;
}

QString Core::both(const char *es, const char *en) const { return QString::fromUtf8(m_locale == "es" ? es : en); }
