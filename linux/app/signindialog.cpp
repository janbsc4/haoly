#include <QBoxLayout>
#include <QLabel>
#include <QLineEdit>
#include <QPushButton>
#include <QRadioButton>
#include <QStyle>

#include "dialogs.h"
#include "google.h"
#include "look.h"

SignInDialog::SignInDialog(Core &core, QWidget *parent)
    : QDialog(parent), m_core(core), m_layout(new QVBoxLayout(this)), m_email(core.account()["email"].toString()) {
    setWindowTitle(core.text("account.title"));
    setMinimumWidth(400);
    change(SignIn);
}

static QPushButton *link(const QString &text) {
    auto *button = new QPushButton(text);
    button->setFlat(true);
    button->setAutoDefault(false);
    return button;
}

void SignInDialog::change(Mode mode) {
    m_mode = mode;
    if (m_emailField) m_email = m_emailField->text();
    Look::clear(m_layout);
    static const char *const names[] = {"signIn", "create", "reset"};
    const QString words = QString("account.signIn.modes.") + names[mode] + '.';
    m_layout->addWidget(Look::centered(
        Look::label(m_core.text(mode == Reset ? words + "title" : "account.title"), 1.4, QFont::DemiBold)
    ));
    m_layout->addWidget(Look::centered(
        Look::label(m_core.text(mode == Reset ? "account.signIn.resetIntro" : "account.body"))
    ));

    m_choices.clear();
    // Someone who only has to sign in again keeps everything.
    if (mode != Reset && m_core.account()["email"].toString().isEmpty()) addGuestStudy();

    m_google = nullptr;
    const QString clientId = m_core.account()["googleClientId"].toString();
    if (mode != Reset && !clientId.isEmpty()) {
        m_google = new QPushButton(m_core.text("account.signIn.googleReady"));
        m_google->setAutoDefault(false);
        connect(m_google, &QPushButton::clicked, this, [this, clientId] {
            // The button stays: the learner may close the page and start again.
            Google::get().ask(clientId, this, [this](QJsonObject answer) {
                answer["guest"] = guest();
                setWorking(true);
                activateWindow();
                m_core.request("google.signIn", answer, this, [this](const QJsonObject &reply) { finish(reply); });
            });
        });
        m_layout->addWidget(m_google);
        m_layout->addWidget(Look::centered(Look::quiet(Look::label(m_core.text("account.signIn.or")))));
    }

    m_emailField = new QLineEdit(m_email);
    m_emailField->setPlaceholderText(m_core.text("account.signIn.email"));
    m_emailField->setAccessibleName(m_core.text("account.signIn.email"));
    m_emailField->setInputMethodHints(Qt::ImhEmailCharactersOnly);
    m_layout->addWidget(m_emailField);
    m_password = nullptr;
    if (mode != Reset) {
        m_password = new QLineEdit;
        const QString name = m_core.text(mode == Create ? "account.signIn.newPassword" : "account.signIn.password");
        m_password->setEchoMode(QLineEdit::Password);
        m_password->setPlaceholderText(name);
        m_password->setAccessibleName(name);
        m_layout->addWidget(m_password);
    }
    m_problem = Look::label(mode == Create ? m_core.text("account.signIn.passwordHint") : QString());
    m_problem->setVisible(mode == Create);
    m_layout->addWidget(m_problem);
    m_submit = Look::mainButton(m_core.text(words + "submit"));
    connect(m_submit, &QPushButton::clicked, this, &SignInDialog::submit);
    m_layout->addWidget(m_submit);

    if (mode == Create) {
        QLabel *privacy = Look::quiet(Look::label(
            m_core.text("account.signIn.privacy.before") + "<a href=\"https://haoly.app/" + m_core.locale()
            + "/privacy/\">" + m_core.text("account.signIn.privacy.link") + "</a>"
            + m_core.text("account.signIn.privacy.after")
        ));
        privacy->setTextFormat(Qt::RichText);
        privacy->setOpenExternalLinks(true);
        m_layout->addWidget(privacy);
    }
    const auto addLink = [this](const char *path, Mode mode) {
        QPushButton *button = link(m_core.text(path));
        connect(button, &QPushButton::clicked, this, [this, mode] { change(mode); });
        m_layout->addWidget(button);
    };
    if (mode == SignIn) {
        addLink("account.signIn.createAccount", Create);
        addLink("account.signIn.forgotPassword", Reset);
    } else {
        addLink(mode == Create ? "account.signIn.haveAccount" : "account.signIn.backToSignIn", SignIn);
    }
    QPushButton *later = link(m_core.text("account.signIn.notNow"));
    connect(later, &QPushButton::clicked, this, &QDialog::reject);
    m_layout->addWidget(later);
    (m_email.isEmpty() || !m_password ? m_emailField : m_password)->setFocus();
    fit();
}

// A dialog does not make room for text that wraps by itself, and would cut it off.
void SignInDialog::fit() {
    m_layout->activate();
    const int width = isVisible() ? this->width() : minimumWidth();
    resize(width, m_layout->totalHeightForWidth(width));
}

// What happens to what was studied on this computer, before anyone signs in.
void SignInDialog::addGuestStudy() {
    if (!m_core.account()["hasGuestStudy"].toBool()) {
        if (m_mode == SignIn) m_layout->addWidget(Look::centered(Look::label(m_core.text("account.signIn.guest.nothingHere"))));
        return;
    }
    m_layout->addWidget(Look::label(m_core.text("account.signIn.guest.joins")));
    // A new account has nothing that could be kept instead.
    if (m_mode != SignIn) return;
    m_layout->addWidget(Look::label(m_core.text("account.signIn.guest.question"), 1, QFont::DemiBold));
    const auto addChoice = [this](const char *name, const char *detail, bool discards) {
        auto *choice = new QRadioButton(m_core.text(name));
        choice->setChecked(m_discards == discards);
        choice->setAccessibleDescription(m_core.text(detail));
        connect(choice, &QRadioButton::clicked, this, [this, discards] { m_discards = discards; });
        m_layout->addWidget(choice);
        m_choices += choice;
        QLabel *words = Look::quiet(Look::label(m_core.text(detail)));
        // Below the words of the button.
        const int indent = style()->pixelMetric(QStyle::PM_ExclusiveIndicatorWidth) + style()->pixelMetric(QStyle::PM_RadioButtonLabelSpacing);
        words->setContentsMargins(indent, 0, 0, 0);
        m_layout->addWidget(words);
    };
    addChoice("account.signIn.guest.join", "account.signIn.guest.joinDetail", false);
    addChoice("account.signIn.guest.discard", "account.signIn.guest.discardDetail", true);
    m_layout->addSpacing(m_layout->spacing());
}

QString SignInDialog::guest() const { return m_mode == SignIn && m_discards ? "discard" : "join"; }

void SignInDialog::setWorking(bool isWorking) {
    static const char *const names[] = {"signIn", "create", "reset"};
    m_submit->setText(m_core.text(QString("account.signIn.modes.") + names[m_mode] + (isWorking ? ".pending" : ".submit")));
    m_submit->setEnabled(!isWorking);
    if (m_google) m_google->setEnabled(!isWorking);
    for (QRadioButton *choice : m_choices) choice->setEnabled(!isWorking);
}

void SignInDialog::submit() {
    m_email = m_emailField->text().trimmed();
    const QString password = m_password ? m_password->text() : QString();
    if (m_email.isEmpty() || (m_password && password.isEmpty())) return;
    setWorking(true);
    const char *command = m_mode == SignIn ? "signIn" : m_mode == Create ? "createAccount" : "resetPassword";
    m_core.request(command, {{"email", m_email}, {"password", password}, {"guest", guest()}}, this,
                   [this](const QJsonObject &reply) { finish(reply); });
}

void SignInDialog::finish(const QJsonObject &reply) {
    setWorking(false);
    m_problem->show();
    if (!reply["done"].toBool()) {
        m_problem->setText(reply["problem"].toString());
        Look::colored(m_problem, Look::Wrong);
    } else if (m_mode == Reset) {
        m_problem->setText(m_core.text("account.signIn.resetSent"));
    } else if (m_mode == Create && !m_core.account()["isVerified"].toBool()) {
        showCreated();
    } else {
        return accept();
    }
    fit();
}

void SignInDialog::showCreated() {
    Look::clear(m_layout);
    m_emailField = nullptr;
    m_layout->addWidget(Look::centered(
        Look::label(m_core.text("account.signIn.created.title"), 1.4, QFont::DemiBold)
    ));
    m_layout->addWidget(Look::centered(Look::label(m_core.text("account.signIn.created.body"))));
    m_layout->addWidget(Look::centered(Look::label(
        m_core.text("account.signIn.created.verifyBody", {{"email", m_core.account()["email"].toString()}})
    )));
    QPushButton *done = Look::mainButton(m_core.text("account.signIn.created.done"));
    connect(done, &QPushButton::clicked, this, &QDialog::accept);
    m_layout->addWidget(done);
    fit();
}
