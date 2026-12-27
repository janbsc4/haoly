#pragma once
#include <QDialog>

#include "core.h"
#include "speech.h"

class QBoxLayout;
class QLabel;
class QLineEdit;
class QPushButton;
class QRadioButton;

// Signing in, creating an account and resetting a password.
class SignInDialog : public QDialog {
    Q_OBJECT

public:
    SignInDialog(Core &core, QWidget *parent);

private:
    enum Mode { SignIn, Create, Reset };
    void change(Mode mode);
    void addGuestStudy();
    void fit();
    QString guest() const;
    void showCreated();
    void submit();
    void finish(const QJsonObject &reply);
    void setWorking(bool isWorking);

    Core &m_core;
    Mode m_mode = SignIn;
    QBoxLayout *m_layout;
    QString m_email;
    QLineEdit *m_emailField = nullptr;
    QLineEdit *m_password = nullptr;
    QLabel *m_problem = nullptr;
    QPushButton *m_submit = nullptr;
    QPushButton *m_google = nullptr;
    // What is chosen for the progress on this computer, if the account has some already.
    bool m_discards = false;
    QList<QRadioButton *> m_choices;
};

class SettingsDialog : public QDialog {
    Q_OBJECT

public:
    SettingsDialog(Core &core, Speech &speech, QWidget *parent);

signals:
    void languageChosen(const QString &locale);
    void pinyinToggled(bool isShown);
    void signInWanted();

private:
    QWidget *studyTab();
    QWidget *accountTab();
    void showAccount();
    void changePassword();
    void signOut(bool discarding = false);
    void startOver();
    void deleteAccount();
    void confirmIdentity();
    void tell(const QString &text);

    Core &m_core;
    Speech &m_speech;
    QBoxLayout *m_account = nullptr;
    QJsonObject m_shownAccount;
    QString m_notice;
};
