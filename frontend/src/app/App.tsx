import type { ComponentType } from "react"
import { createBrowserRouter, Navigate, RouterProvider } from "react-router-dom"
import { ContainedLayout, MainLayout } from "~/components/layout/MainLayout"
import { TextSizeProvider } from "~/components/accessibility/TextSizeProvider"
import { LanguageProvider } from "~/i18n/LanguageProvider"
import { AuthProvider } from "~/features/auth/AuthProvider"
import { RequireAuth } from "~/features/auth/RequireAuth"
import { HomePage } from "~/features/home/HomePage"
import { NotFoundPage } from "~/features/public-info/NotFoundPage"
import { RouteErrorPage } from "./RouteErrorPage"

/** Shown only while the first page's code loads; later navigations keep the current page until the next is ready. */
function InitialLoad() {
  return <div className="min-h-screen bg-brand-background" aria-busy="true" />
}

/** Load a page on demand: its code is a separate file in the production build. The home page is always included. */
function page<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  return async () => ({ Component: (await load())[name] })
}

const router = createBrowserRouter([
  {
    path: "/",
    element: <MainLayout />,
    errorElement: <RouteErrorPage />,
    HydrateFallback: InitialLoad,
    children: [
      // Public Citizen Desk (full-bleed hero, so outside the contained layout).
      { index: true, element: <HomePage /> },
      {
        element: <ContainedLayout />,
        children: [
          // Public, read-only information — open to every visitor.
          { path: "representatives", lazy: page(() => import("~/features/representatives/RepresentativesPage"), "RepresentativesPage") },
          { path: "citizen-services", lazy: page(() => import("~/features/citizen-services/CitizenServicesPage"), "CitizenServicesPage") },
          { path: "services/:slug", lazy: page(() => import("~/features/citizen-services/ServiceDetailPage"), "ServiceDetailPage") },
          { path: "city", lazy: async () => { const { PublicInfoPage } = await import("~/features/public-info/PublicInfoPage"); return { element: <PublicInfoPage topic="city" /> } } },
          { path: "notices", lazy: async () => { const { PublicInfoPage } = await import("~/features/public-info/PublicInfoPage"); return { element: <PublicInfoPage topic="notices" /> } } },
          { path: "departments", lazy: async () => { const { PublicInfoPage } = await import("~/features/public-info/PublicInfoPage"); return { element: <PublicInfoPage topic="departments" /> } } },
          { path: "contact", lazy: page(() => import("~/features/public-info/ContactPage"), "ContactPage") },
          { path: "photo-credits", lazy: page(() => import("~/features/public-info/PhotoCreditsPage"), "PhotoCreditsPage") },
          { path: "login", lazy: page(() => import("~/features/auth/AuthPages"), "LoginPage") },
          { path: "register", lazy: page(() => import("~/features/auth/AuthPages"), "RegisterPage") },

          // Municipal Fund Transparency (Phase 2): public reading; the admin page is checked by the server.
          {
            path: "funds",
            lazy: page(() => import("~/features/funds/FundsLayout"), "FundsLayout"),
            children: [
              { index: true, lazy: page(() => import("~/features/funds/FundsOverviewPage"), "FundsOverviewPage") },
              { path: "prabhags", lazy: page(() => import("~/features/funds/FundsWardsPage"), "FundsWardsPage") },
              { path: "prabhags/:ward", lazy: page(() => import("~/features/funds/FundsWardsPage"), "FundsWardDetailPage") },
              { path: "projects", lazy: page(() => import("~/features/funds/FundsProjectsPage"), "FundsProjectsPage") },
              { path: "projects/:code", lazy: page(() => import("~/features/funds/FundsProjectDetailPage"), "FundsProjectDetailPage") },
              { path: "sources", lazy: page(() => import("~/features/funds/FundsSourcesPage"), "FundsSourcesPage") },
              { path: "admin", lazy: page(() => import("~/features/funds/FundsAdminPage"), "FundsAdminPage") },
            ],
          },

          // Citizen Idea Bank (Phase 3): published ideas are public; submitting and editing need a login.
          { path: "ideas", lazy: page(() => import("~/features/ideas/IdeasFeedPage"), "IdeasFeedPage") },
          { path: "ideas/:reference", lazy: page(() => import("~/features/ideas/IdeaDetailPage"), "IdeaDetailPage") },

          // Community – Jan Awaaz (Phase 4): published issues and representations are public;
          // raising, supporting and administration need a login (the server checks every role).
          { path: "jan-awaaz", lazy: page(() => import("~/features/jan-awaaz/JanAwaazHomePage"), "JanAwaazHomePage") },
          { path: "jan-awaaz/issues/:reference", lazy: page(() => import("~/features/jan-awaaz/IssueDetailPage"), "IssueDetailPage") },
          { path: "jan-awaaz/issues/:reference/representation", lazy: page(() => import("~/features/jan-awaaz/RepresentationPage"), "RepresentationPage") },

          // Citizen transactions and personal records — demo login required.
          {
            element: <RequireAuth />,
            children: [
              // The authorised official profiles of this account (the server decides which).
              { path: "switch-profile", lazy: page(() => import("~/features/mayor/ProfileSwitcher"), "SwitchProfilePage") },
              { path: "my-account", lazy: page(() => import("~/features/dashboard/DashboardPage"), "DashboardPage") },
              { path: "ideas/new", lazy: page(() => import("~/features/ideas/IdeaFormPage"), "IdeaFormPage") },
              { path: "ideas/:reference/edit", lazy: page(() => import("~/features/ideas/IdeaFormPage"), "IdeaFormPage") },
              { path: "jan-awaaz/new", lazy: page(() => import("~/features/jan-awaaz/RaiseIssuePage"), "RaiseIssuePage") },
              { path: "jan-awaaz/my-activity", lazy: page(() => import("~/features/jan-awaaz/MyActivityPage"), "MyActivityPage") },
              { path: "jan-awaaz/admin", lazy: page(() => import("~/features/jan-awaaz/JanAwaazAdminPage"), "JanAwaazAdminPage") },
              { path: "jan-awaaz/admin/issues/:reference", lazy: page(() => import("~/features/jan-awaaz/AdminIssuePage"), "AdminIssuePage") },
              // Complaint records: the API returns only the signed-in citizen's own complaints.
              { path: "complaints", lazy: page(() => import("~/features/complaints/MyComplaintsPage"), "MyComplaintsPage") },
              { path: "complaints/:reference", lazy: page(() => import("~/features/complaints/ComplaintDetailPage"), "ComplaintDetailPage") },
              {
                // Existing modules, unchanged; the layout adds a "demonstration only" notice.
                lazy: page(() => import("~/features/auth/DemoTransactionLayout"), "DemoTransactionLayout"),
                children: [
                  { path: "property-tax", lazy: page(() => import("~/features/property-tax/PropertyTaxPage"), "PropertyTaxPage") },
                  { path: "water-tax", lazy: page(() => import("~/features/certificates/WaterTaxPage"), "WaterTaxPage") },
                  { path: "birth-certificate", lazy: page(() => import("~/features/certificates/BirthCertificatePage"), "BirthCertificatePage") },
                  { path: "death-certificate", lazy: page(() => import("~/features/certificates/DeathCertificatePage"), "DeathCertificatePage") },
                  { path: "property-services", lazy: page(() => import("~/features/property-services/PropertyServicesPage"), "PropertyServicesPage") },
                  { path: "grievances", lazy: page(() => import("~/features/grievances/GrievancePage"), "GrievancePage") },
                ],
              },
            ],
          },

          { path: "*", element: <NotFoundPage /> },
        ],
      },
    ],
  },
  {
    // Official workspaces: their own shell, separate from the citizen pages. The layouts ask the server which
    // profile this session uses, and every API call is authorised again on the server.
    element: <RequireAuth />,
    errorElement: <RouteErrorPage />,
    HydrateFallback: InitialLoad,
    children: [
      {
        path: "/mayor",
        lazy: page(() => import("~/features/mayor/layouts"), "MayorLayout"),
        children: [
          { index: true, lazy: page(() => import("~/features/mayor/MayorHomePage"), "MayorHomePage") },
          { path: "complaints", lazy: page(() => import("~/features/mayor/ComplaintPages"), "ComplaintsPage") },
          { path: "complaints/accountability", lazy: page(() => import("~/features/mayor/ComplaintPages"), "AccountabilityPage") },
          { path: "complaints/prabhags", lazy: page(() => import("~/features/mayor/ComplaintPages"), "PrabhagsPage") },
          { path: "complaints/recurring", lazy: page(() => import("~/features/mayor/RecurringPages"), "RecurringPage") },
          { path: "complaints/recurring/:id", lazy: page(() => import("~/features/mayor/RecurringPages"), "RecurringDetailPage") },
          { path: "complaints/:reference", lazy: page(() => import("~/features/mayor/ComplaintPages"), "MayorComplaintPage") },
          { path: "tasks", lazy: page(() => import("~/features/mayor/TaskPages"), "TasksPage") },
          { path: "tasks/new", lazy: page(() => import("~/features/mayor/TaskPages"), "TaskFormPage") },
          { path: "tasks/:reference", lazy: page(() => import("~/features/mayor/TaskPages"), "TaskPage") },
          { path: "ideas", lazy: page(() => import("~/features/mayor/MayorIdeaPages"), "MayorIdeasPage") },
          { path: "ideas/matches", lazy: page(() => import("~/features/mayor/MayorIdeaPages"), "IdeaMatchesPage") },
          { path: "ideas/:reference", lazy: page(() => import("~/features/mayor/MayorIdeaPages"), "MayorIdeaPage") },
          { path: "jan-awaaz", lazy: page(() => import("~/features/mayor/CivicPages"), "MayorCivicPage") },
          { path: "jan-awaaz/:reference", lazy: page(() => import("~/features/mayor/CivicPages"), "MayorCivicDetailPage") },
          { path: "announcements", lazy: page(() => import("~/features/mayor/AnnouncementsPage"), "AnnouncementsPage") },
          { path: "announcements/new", lazy: page(() => import("~/features/mayor/AnnouncementsPage"), "AnnouncementFormPage") },
          { path: "announcements/:id/edit", lazy: page(() => import("~/features/mayor/AnnouncementsPage"), "AnnouncementFormPage") },
          { path: "notifications", lazy: page(() => import("~/features/mayor/NotificationsPage"), "NotificationsPage") },
          { path: "deputy-submissions", lazy: page(() => import("~/features/mayor/MayorDeputyPage"), "MayorDeputySubmissionsPage") },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
      {
        // The Deputy Mayor's workspace: the same task records as the Mayor's, seen by the recipient.
        path: "/deputy-mayor",
        lazy: page(() => import("~/features/mayor/layouts"), "DeputyLayout"),
        children: [
          { index: true, lazy: page(() => import("~/features/mayor/DeputyPages"), "DeputyHomePage") },
          { path: "tasks", lazy: page(() => import("~/features/mayor/DeputyPages"), "DeputyTasksPage") },
          { path: "tasks/:reference", lazy: page(() => import("~/features/mayor/DeputyPages"), "DeputyTaskPage") },
          { path: "submissions", lazy: page(() => import("~/features/mayor/DeputyPages"), "DeputySubmissionsPage") },
          { path: "sent", lazy: page(() => import("~/features/mayor/DeputySentPages"), "DeputySentPage") },
          { path: "sent/new", lazy: page(() => import("~/features/mayor/DeputySentPages"), "DeputySentFormPage") },
          { path: "sent/:reference", lazy: page(() => import("~/features/mayor/DeputySentPages"), "DeputySentTaskPage") },
          { path: "complaints", lazy: page(() => import("~/features/mayor/DeputyRecordPages"), "DeputyComplaintsPage") },
          { path: "complaints/recurring/:id", lazy: page(() => import("~/features/mayor/DeputyRecordPages"), "DeputyGroupPage") },
          { path: "complaints/:reference", lazy: page(() => import("~/features/mayor/DeputyRecordPages"), "DeputyComplaintPage") },
          { path: "ideas", lazy: page(() => import("~/features/mayor/DeputyRecordPages"), "DeputyIdeasPage") },
          { path: "ideas/:reference", lazy: page(() => import("~/features/mayor/DeputyRecordPages"), "DeputyIdeaPage") },
          { path: "jan-awaaz", lazy: page(() => import("~/features/mayor/DeputyRecordPages"), "DeputyCivicPage") },
          { path: "jan-awaaz/:reference", lazy: page(() => import("~/features/mayor/DeputyRecordPages"), "DeputyCivicDetailPage") },
          { path: "notifications", lazy: page(() => import("~/features/mayor/NotificationsPage"), "NotificationsPage") },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
      {
        // The Commissioner's workspace: leadership assignments answered in the same records, departmental tasks sent to department desks.
        path: "/commissioner",
        lazy: page(() => import("~/features/mayor/layouts"), "CommissionerLayout"),
        children: [
          { index: true, lazy: page(() => import("~/features/mayor/CommissionerPages"), "CommissionerHomePage") },
          { path: "tasks", lazy: page(() => import("~/features/mayor/CommissionerPages"), "CommissionerTasksPage") },
          { path: "tasks/new", lazy: page(() => import("~/features/mayor/CommissionerPages"), "CommissionerTaskFormPage") },
          { path: "tasks/:reference", lazy: page(() => import("~/features/mayor/CommissionerPages"), "CommissionerTaskPage") },
          { path: "leadership", element: <Navigate to="/commissioner/tasks" replace /> },
          { path: "leadership/:reference", lazy: page(() => import("~/features/mayor/CommissionerPages"), "CommissionerLeadershipPage") },
          { path: "departments", lazy: page(() => import("~/features/mayor/CommissionerPages"), "CommissionerDepartmentsPage") },
          { path: "departments/:code", lazy: page(() => import("~/features/mayor/CommissionerPages"), "CommissionerDepartmentPage") },
          { path: "funds", lazy: page(() => import("~/features/mayor/CommissionerPages"), "CommissionerFundsPage") },
          { path: "reports", lazy: page(() => import("~/features/mayor/CommissionerPages"), "CommissionerReportsPage") },
          { path: "submissions", lazy: page(() => import("~/features/mayor/CommissionerPages"), "CommissionerSubmissionsPage") },
          { path: "audit", lazy: page(() => import("~/features/mayor/CommissionerPages"), "CommissionerAuditPage") },
          { path: "civic", lazy: page(() => import("~/features/mayor/CommissionerPages"), "CommissionerCivicPage") },
          { path: "complaints", lazy: page(() => import("~/features/mayor/DeputyRecordPages"), "DeputyComplaintsPage") },
          { path: "complaints/recurring/:id", lazy: page(() => import("~/features/mayor/DeputyRecordPages"), "DeputyGroupPage") },
          { path: "complaints/:reference", lazy: page(() => import("~/features/mayor/DeputyRecordPages"), "DeputyComplaintPage") },
          { path: "ideas", lazy: page(() => import("~/features/mayor/DeputyRecordPages"), "DeputyIdeasPage") },
          { path: "ideas/:reference", lazy: page(() => import("~/features/mayor/DeputyRecordPages"), "DeputyIdeaPage") },
          { path: "jan-awaaz", lazy: page(() => import("~/features/mayor/DeputyRecordPages"), "DeputyCivicPage") },
          { path: "jan-awaaz/:reference", lazy: page(() => import("~/features/mayor/DeputyRecordPages"), "DeputyCivicDetailPage") },
          { path: "notifications", lazy: page(() => import("~/features/mayor/NotificationsPage"), "NotificationsPage") },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
      {
        path: "/official",
        lazy: page(() => import("~/features/mayor/layouts"), "OfficialLayout"),
        children: [
          { index: true, lazy: page(() => import("~/features/mayor/OfficialPages"), "OfficialHomePage") },
          { path: "tasks/:reference", lazy: page(() => import("~/features/mayor/OfficialPages"), "OfficialTaskPage") },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
    ],
  },
])

function App() {
  return (
    <LanguageProvider>
      <TextSizeProvider>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </TextSizeProvider>
    </LanguageProvider>
  )
}

export default App
