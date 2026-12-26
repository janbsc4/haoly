#include <QBoxLayout>
#include <QLabel>
#include <QListWidget>
#include <QPushButton>

#include "look.h"
#include "pages.h"

static constexpr int envelopeWidth = 92;

PacksPage::PacksPage(Core &core, Navigator &navigator)
    : m_core(core), m_navigator(navigator), m_list(new QListWidget), m_title(Look::label(QString(), 1.3, QFont::DemiBold)),
      m_description(Look::label(QString())), m_open(Look::mainButton({})) {
    auto *layout = new QVBoxLayout(this);
    layout->addWidget(Look::label(core.text("packs.intro")));

    m_list->setViewMode(QListView::IconMode);
    m_list->setMovement(QListView::Static);
    m_list->setResizeMode(QListView::Adjust);
    m_list->setWordWrap(true);
    m_list->setItemDelegate(new Look::SelectionDelegate(m_list));
    // The envelopes lie on the window.
    m_list->setFrameShape(QFrame::NoFrame);
    m_list->viewport()->setAutoFillBackground(false);
    m_list->setSpacing(8);
    m_list->setIconSize(QSize(envelopeWidth, envelopeWidth * 214 / 132));
    m_list->setGridSize(QSize(168, envelopeWidth * 214 / 132 + 4 * fontMetrics().height()));
    layout->addWidget(m_list, 1);

    auto *details = new QHBoxLayout;
    auto *words = new QVBoxLayout;
    words->addWidget(m_title);
    words->addWidget(m_description);
    details->addLayout(words, 1);
    details->addWidget(m_open, 0, Qt::AlignVCenter);
    layout->addLayout(details);

    connect(m_list, &QListWidget::currentItemChanged, this, &PacksPage::showSelected);
    connect(m_list, &QListWidget::itemActivated, this, [this] { m_open->click(); });
    connect(m_open, &QPushButton::clicked, this, [this] {
        const QString id = m_list->currentItem()->data(Qt::UserRole).toString();
        if (m_openPacks.contains(id)) {
            m_navigator.open("study");
        } else {
            m_navigator.openPack(id);
        }
    });
}

void PacksPage::refresh() {
    const QJsonArray openPacks = m_core.state()["openPacks"].toArray();
    if (m_list->count() > 0 && openPacks == m_openPacks) return;
    const QString selected = m_list->currentItem() ? m_list->currentItem()->data(Qt::UserRole).toString() : QString();
    m_openPacks = openPacks;
    m_list->clear();
    // The ones still sealed first.
    for (const bool isOpen : {false, true}) {
        for (const QString &id : m_core.packIds()) {
            if (openPacks.contains(id) != isOpen) continue;
            const QJsonObject pack = m_core.pack(id);
            QIcon icon;
            const QPixmap envelope = Look::envelope(pack, m_core.content(), envelopeWidth, isOpen, devicePixelRatioF());
            // Selecting one must not tint its drawing.
            icon.addPixmap(envelope, QIcon::Normal);
            icon.addPixmap(envelope, QIcon::Selected);
            auto *item = new QListWidgetItem(icon, m_core.localized(pack["title"]).toString(), m_list);
            item->setData(Qt::UserRole, id);
            // Otherwise the names get no more room than the envelopes.
            item->setSizeHint(m_list->gridSize());
            item->setToolTip(m_core.localized(pack["description"]).toString());
            item->setData(Qt::AccessibleDescriptionRole, m_core.text(isOpen ? "packs.opened" : "packs.unopened"));
            if (id == selected) m_list->setCurrentItem(item);
        }
    }
    if (!m_list->currentItem()) m_list->setCurrentRow(0);
}

void PacksPage::showSelected() {
    if (!m_list->currentItem()) return;
    const QString id = m_list->currentItem()->data(Qt::UserRole).toString();
    const QJsonObject pack = m_core.pack(id);
    const bool isOpen = m_openPacks.contains(id);
    m_title->setText(m_core.localized(pack["title"]).toString() + " · " + m_core.localized(pack["size"]).toString());
    m_description->setText(m_core.localized(pack["description"]).toString());
    m_open->setText(isOpen ? m_core.text("goToStudy") : m_core.localized(pack["confirmOpen"]).toString());
}
