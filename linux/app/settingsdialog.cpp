#include <QBoxLayout>
#include <QCheckBox>
#include <QComboBox>
#include <QDialogButtonBox>
#include <QFormLayout>
#include <QInputDialog>
#include <QLabel>
#include <QLineEdit>
#include <QMessageBox>
#include <QPushButton>
#include <QSettings>
#include <QTabWidget>

#include "dialogs.h"
#include "google.h"
#include "look.h"

SettingsDialog::SettingsDialog(Core &core, Speech &speech, QWidget *parent)
    : QDialog(parent), m_core(core), m_speech(speech) {
    setWindowTitle(core.both("Preferencias", "Settings"));
    setMinimumWidth(520);
    auto *layout = new QVBoxLayout(this);
    auto *tabs = new QTabWidget;
    tabs->addTab(studyTab(), core.text("views.study"));
    if (core.account()["isAvailable"].toBool()) tabs->addTab(accountTab(), core.both("Cuenta", "Account"));
    layout->addWidget(tabs);
    auto *buttons = new QDialogButtonBox(QDialogButtonBox::Close);
    connect(buttons, &QDialogButtonBox::rejected, this, &QDialog::reject);
    layout->addWidget(buttons);
}

QWidget *SettingsDialog::studyTab() {
    auto *tab = new QWidget;
    auto *form = new QFormLayout(tab);

    auto *language = new QComboBox;
    language->addItem("Español", "es");
    language->addItem("English", "en");
    language->setCurrentIndex(language->findData(m_core.locale()));
    connect(language, &QComboBox::activated, this, [this, language] {
        emit languageChosen(language->currentData().toString());
    });
    form->addRow(m_core.text("language"), language);

    auto *pinyin = new QCheckBox(m_core.text("promptPinyin"));
    pinyin->setChecked(QSettings().value("promptPinyin", true).toBool());
    connect(pinyin, &QCheckBox::toggled, this, &SettingsDialog::pinyinToggled);
    form->addRow(QString(), pinyin);

    auto *mute = new QCheckBox(m_core.text("voice.mute"));
    mute->setChecked(m_speech.isMuted());
    connect(mute, &QCheckBox::toggled, this, [this](bool isMuted) {
        m_speech.setMuted(isMuted);
        m_core.act("state");
    });
    form->addRow(QString(), mute);

    auto *voice = new QComboBox;
    QLabel *note = Look::quiet(Look::label(QString()));
    const auto fill = [this, voice, note] {
        voice->clear();
        voice->addItem(m_core.text("voice.systemDefault"), "");
        for (const Speech::Voice &found : m_speech.voices()) voice->addItem(found.name, found.id);
        voice->setCurrentIndex(qMax(0, voice->findData(m_speech.voice())));
        note->setText(m_speech.hasNoVoice() ? m_core.text("voice.empty") : m_core.both(
            "Haoly habla con las voces de Speech Dispatcher. La de eSpeak suena robótica y marca mal algunos tonos: si puedes, añade otra voz china, por ejemplo de Piper.",
            "Haoly speaks with the voices of Speech Dispatcher. eSpeak's sounds robotic and gets some tones wrong: if you can, add another Chinese voice, such as one from Piper."
        ));
    };
    fill();
    connect(&m_speech, &Speech::voicesFound, voice, fill);
    connect(voice, &QComboBox::activated, this, [this, voice] { m_speech.setVoice(voice->currentData().toString()); });
    form->addRow(m_core.text("voice.label"), voice);
    form->addRow(QString(), note);

    auto *reset = new QPushButton(m_core.text("reset.button") + "…");
    reset->setAutoDefault(false);
    connect(reset, &QPushButton::clicked, this, &SettingsDialog::startOver);
    form->addRow(QString(), reset);
    return tab;
}

void SettingsDialog::startOver() {
    const bool isGuest = !m_core.account()["email"].isString();
    QMessageBox question(QMessageBox::Warning, m_core.text("reset.button"),
                         m_core.text(isGuest ? "reset.guestDescription" : "reset.accountDescription"),
                         QMessageBox::Cancel, this);
    QPushButton *reset = question.addButton(m_core.text("reset.confirm"), QMessageBox::DestructiveRole);
    question.setDefaultButton(QMessageBox::Cancel);
    question.exec();
    if (question.clickedButton() != reset) return;
    m_core.request("startOver", {}, this, [this, isGuest](const QJsonObject &reply) {
        const bool isDone = reply["done"].toBool();
        QMessageBox::information(this, m_core.text("reset.button"), m_core.text(
            !isDone ? "account.resetFailed" : isGuest ? "reset.done" : "account.resetDone"
        ));
    });
}

// MARK: The account

QWidget *SettingsDialog::accountTab() {
    auto *tab = new QWidget;
    m_account = new QVBoxLayout(tab);
    showAccount();
    connect(&m_core, &Core::changed, this, [this] {
        if (m_core.account() != m_shownAccount) showAccount();
    });
    return tab;
}

void SettingsDialog::tell(const QString &text) {
    m_notice = text;
    showAccount();
}

void SettingsDialog::showAccount() {
    Look::clear(m_account);
    const QJsonObject account = m_shownAccount = m_core.account();
    const auto addRow = [this](const QString &text, const QString &action, auto pressed) {
        auto *row = new QHBoxLayout;
        row->addWidget(Look::label(text), 1);
        if (!action.isEmpty()) {
            auto *button = new QPushButton(action);
            button->setAutoDefault(false);
            connect(button, &QPushButton::clicked, this, pressed);
            row->addWidget(button);
        }
        m_account->addLayout(row);
    };
    const auto nothing = [] {};
    if (!account["email"].isString()) {
        addRow(m_core.text("account.body"), m_core.text("account.signInButton"), [this] { emit signInWanted(); });
        m_account->addStretch();
        return;
    }

    const QString sync = account["sync"].toString();
    if (account["mustSignInAgain"].toBool()) {
        addRow(account["email"].toString(), m_core.text("account.signIn.modes.signIn.submit"), [this] { emit signInWanted(); });
    } else {
        const bool canRetry = sync == "offline" || sync == "error";
        addRow(account["email"].toString() + " · " + m_core.text("account.sync." + sync),
               canRetry ? m_core.text("account.sync.retry") : QString(), [this] { m_core.act("sync"); });
    }
    if (!account["isVerified"].toBool()) {
        addRow(m_core.text("account.settings.unverified"), m_core.text("account.verification.resend"), [this] {
            m_core.request("sendVerification", {}, this, [this](const QJsonObject &reply) {
                tell(reply["done"].toBool() ? m_core.text("account.verification.sent") : reply["problem"].toString());
            });
        });
    }
    const bool hasPassword = account["hasPassword"].toBool();
    addRow(m_core.text(hasPassword ? "account.settings.password.heading" : "account.settings.addPassword.body"),
           m_core.text(hasPassword ? "account.settings.password.submit" : "account.settings.addPassword.submit") + "…",
           [this] { changePassword(); });
    if (account["hasGoogle"].toBool()) {
        addRow(m_core.text("account.settings.google.connected"), {}, nothing);
    } else if (const QString clientId = account["googleClientId"].toString(); !clientId.isEmpty()) {
        addRow(m_core.text("account.settings.google.body"), m_core.text("account.settings.google.connect"), [this, clientId] {
            Google::get().ask(clientId, this, [this](const QJsonObject &answer) {
                m_core.request("google.connect", answer, this, [this](const QJsonObject &reply) {
                    tell(reply["done"].toBool() ? m_core.text("account.settings.google.done") : reply["problem"].toString());
                });
            });
        });
    }
    if (!m_notice.isEmpty()) m_account->addWidget(Look::quiet(Look::label(m_notice)));
    m_account->addStretch();

    QLabel *privacy = Look::label("<a href=\"https://haoly.app/" + m_core.locale() + "/privacy/\">"
                                  + m_core.text("account.settings.privacy") + "</a>");
    privacy->setTextFormat(Qt::RichText);
    privacy->setOpenExternalLinks(true);
    m_account->addWidget(privacy);
    auto *leaving = new QHBoxLayout;
    auto *remove = new QPushButton(m_core.text("account.settings.delete.button"));
    auto *leave = new QPushButton(m_core.text("account.signOut"));
    for (QPushButton *button : {remove, leave}) {
        button->setAutoDefault(false);
        leaving->addWidget(button);
    }
    connect(remove, &QPushButton::clicked, this, [this] {
        QMessageBox question(QMessageBox::Warning, m_core.text("account.settings.delete.heading"),
                             m_core.text("account.settings.delete.confirmTitle"), QMessageBox::NoButton, this);
        question.setInformativeText(m_core.text("account.settings.delete.confirmBody"));
        QPushButton *confirm = question.addButton(m_core.text("account.settings.delete.confirm"), QMessageBox::DestructiveRole);
        question.setDefaultButton(question.addButton(m_core.text("account.settings.delete.keep"), QMessageBox::RejectRole));
        question.exec();
        if (question.clickedButton() == confirm) deleteAccount();
    });
    connect(leave, &QPushButton::clicked, this, [this] { signOut(); });
    m_account->addLayout(leaving);
}

void SettingsDialog::changePassword() {
    const bool changes = m_core.account()["hasPassword"].toBool();
    QDialog dialog(this);
    dialog.setWindowTitle(m_core.text(changes ? "account.settings.password.heading" : "account.settings.addPassword.heading"));
    auto *form = new QFormLayout(&dialog);
    auto *current = new QLineEdit, *next = new QLineEdit;
    for (QLineEdit *field : {current, next}) field->setEchoMode(QLineEdit::Password);
    if (changes) form->addRow(m_core.text("account.settings.password.current"), current);
    form->addRow(m_core.text("account.settings.password.next"), next);
    form->addRow(Look::quiet(Look::label(m_core.text("account.signIn.passwordHint"))));
    auto *buttons = new QDialogButtonBox(QDialogButtonBox::Ok | QDialogButtonBox::Cancel);
    connect(buttons, &QDialogButtonBox::accepted, &dialog, &QDialog::accept);
    connect(buttons, &QDialogButtonBox::rejected, &dialog, &QDialog::reject);
    form->addRow(buttons);
    if (!changes) current->deleteLater();
    if (dialog.exec() != QDialog::Accepted || next->text().isEmpty()) return;
    const QJsonObject arguments = {{"password", changes ? current->text() : QString()}, {"new", next->text()}};
    m_core.request(changes ? "changePassword" : "addPassword", arguments, this, [this, changes](const QJsonObject &reply) {
        const char *done = changes ? "account.settings.password.done" : "account.settings.addPassword.done";
        tell(reply["done"].toBool() ? m_core.text(done) : reply["problem"].toString());
    });
}

void SettingsDialog::signOut(bool discarding) {
    m_core.request("signOut", {{"discarding", discarding}}, this, [this](const QJsonObject &reply) {
        if (reply["done"].toBool()) return tell({});
        QMessageBox question(QMessageBox::Warning, m_core.text("account.signOut"),
                             m_core.both("Hay respuestas sin sincronizar", "Some answers haven't synced"),
                             QMessageBox::Cancel, this);
        question.setInformativeText(m_core.both(
            "No hemos podido guardarlas en tu cuenta. Si cierras sesión ahora, se perderán.",
            "We couldn't save them to your account. If you sign out now, they will be lost."
        ));
        QPushButton *leave = question.addButton(m_core.text("account.signOut"), QMessageBox::DestructiveRole);
        question.setDefaultButton(QMessageBox::Cancel);
        question.exec();
        if (question.clickedButton() == leave) signOut(true);
    });
}

void SettingsDialog::deleteAccount() {
    tell(m_core.text("account.settings.delete.working"));
    m_core.request("deleteAccount", {}, this, [this](const QJsonObject &reply) {
        if (reply["done"].toBool()) {
            tell({});
            QMessageBox::information(this, m_core.text("account.settings.delete.heading"), m_core.text("account.deleted"));
        } else if (reply["failure"].toString() == "needsRecentSignIn") {
            tell({});
            confirmIdentity();
        } else {
            const bool isIncomplete = reply["failure"].toString() == "deletionIncomplete";
            tell(m_core.text(isIncomplete ? "account.settings.delete.incomplete" : "account.settings.delete.failed"));
        }
    });
}

// Deleting an account takes a sign-in from the last few minutes.
void SettingsDialog::confirmIdentity() {
    const auto proceed = [this](const QJsonObject &reply) {
        if (reply["done"].toBool()) return deleteAccount();
        tell(reply["problem"].toString());
    };
    const QString title = m_core.text("account.settings.reauth.title");
    if (m_core.account()["hasPassword"].toBool()) {
        bool isGiven = false;
        const QString password = QInputDialog::getText(
            this, title, m_core.text("account.settings.reauth.passwordBody"), QLineEdit::Password, {}, &isGiven
        );
        if (isGiven) m_core.request("confirm", {{"password", password}}, this, proceed);
    } else if (QMessageBox::question(this, title, m_core.text("account.settings.reauth.googleBody"),
                                     QMessageBox::Ok | QMessageBox::Cancel) == QMessageBox::Ok) {
        Google::get().ask(m_core.account()["googleClientId"].toString(), this, [this, proceed](const QJsonObject &answer) {
            m_core.request("google.confirm", answer, this, proceed);
        });
    }
}
