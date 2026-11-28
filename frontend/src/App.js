import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Show } from "@clerk/react";
import { Toaster } from "@/components/ui/sonner";
import ClerkAuthProvider from "@/components/auth/ClerkAuthProvider";
import AppShell from "@/components/app/AppShell";
import { LoadingBlock } from "@/components/app/common";
import { MeProvider, useMe } from "@/context/MeContext";
import Landing, { LegalPage } from "@/pages/Landing";
import { SignInPage, SignUpPage, RoleHome, Onboarding } from "@/pages/Auth";
import { NotificationsPage, SettingsPage } from "@/pages/Shared";
import { StudentDashboard, MyAssessments, MyApplications, MyInterviews } from "@/pages/student/Dashboard";
import { StudentProfile, ResumePage } from "@/pages/student/Profile";
import { StudentJobs, StudentJobDetail } from "@/pages/student/Jobs";
import { TakeAssessment, AttemptResult } from "@/pages/student/Assessment";
import { CompanyDashboard, CompanyProfile, CompanyAnalytics } from "@/pages/company/Dashboard";
import { JobForm, CompanyJobs } from "@/pages/company/Jobs";
import { AssessmentBuilder, CompanyAssessments } from "@/pages/company/Assessments";
import { Applicants, Shortlisted, CompanyInterviews } from "@/pages/company/Pipeline";
import { CollegeDashboard, CollegeProfile, Departments, Reports } from "@/pages/college/Dashboard";
import { CollegeStudents } from "@/pages/college/Students";
import { CollegeJobs, CollegeCompanies, Drives, CollegeApplications, CollegeInterviews, CollegePlacements } from "@/pages/college/Tracking";
import { CareerHome, PurchaseHistory } from "@/pages/student/career/CareerHome";
import { ResumeBuilder } from "@/pages/student/career/ResumeBuilder";
import { ResumeEditor } from "@/pages/student/career/ResumeEditor";
import { MockInterview, InterviewRoom } from "@/pages/student/career/MockInterview";
import { CareerSettings, CareerPricing, CareerAnalytics } from "@/pages/admin/CareerAdmin";
import { AdminDashboard, Approvals, OrgsPage, AdminUsers, AdminJobs, AdminActivity, AdminBilling, AdminAnalytics } from "@/pages/admin/Admin";

function RoleGuard({ role, children }) {
  const { me, loading, error } = useMe();
  if (loading || (!me && !error)) return <div className="p-10"><LoadingBlock rows={5} /></div>;
  if (error) return <div className="p-10 text-sm text-red-600" data-testid="me-error">{error}</div>;
  if (me.user.role !== role) return <Navigate to="/app" replace />;
  return children;
}

const Signed = ({ children }) => (
  <>
    <Show when="signed-in">{children}</Show>
    <Show when="signed-out"><Navigate to="/sign-in" replace /></Show>
  </>
);

const area = (role, element) => <Signed><RoleGuard role={role}>{element}</RoleGuard></Signed>;
const shared = [<Route key="n" path="notifications" element={<NotificationsPage />} />, <Route key="s" path="settings" element={<SettingsPage />} />];

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<><Show when="signed-out"><Landing /></Show><Show when="signed-in"><Navigate to="/app" replace /></Show></>} />
      <Route path="/home" element={<Landing />} />
      <Route path="/privacy" element={<LegalPage title="Privacy Policy" />} />
      <Route path="/terms" element={<LegalPage title="Terms of Service" />} />
      <Route path="/sign-in/*" element={<SignInPage />} />
      <Route path="/sign-up/*" element={<SignUpPage />} />
      <Route path="/app" element={<Signed><RoleHome /></Signed>} />
      <Route path="/onboarding" element={<Signed><Onboarding /></Signed>} />
      <Route path="/assessment/:id" element={area("student", <TakeAssessment />)} />
      <Route path="/student" element={area("student", <AppShell />)}>
        <Route index element={<StudentDashboard />} />
        <Route path="profile" element={<StudentProfile />} />
        <Route path="jobs" element={<StudentJobs />} />
        <Route path="jobs/:id" element={<StudentJobDetail />} />
        <Route path="assessments" element={<MyAssessments />} />
        <Route path="attempts/:id" element={<AttemptResult />} />
        <Route path="applications" element={<MyApplications />} />
        <Route path="interviews" element={<MyInterviews />} />
        <Route path="resume" element={<ResumePage />} />
        <Route path="career" element={<CareerHome />} />
        <Route path="career/purchases" element={<PurchaseHistory />} />
        <Route path="career/resume" element={<ResumeBuilder />} />
        <Route path="career/resume/:id" element={<ResumeEditor />} />
        <Route path="career/interview" element={<MockInterview />} />
        <Route path="career/interview/:id" element={<InterviewRoom />} />
        {shared}
      </Route>
      <Route path="/company" element={area("company", <AppShell />)}>
        <Route index element={<CompanyDashboard />} />
        <Route path="profile" element={<CompanyProfile />} />
        <Route path="jobs" element={<CompanyJobs />} />
        <Route path="jobs/new" element={<JobForm />} />
        <Route path="jobs/:id/edit" element={<JobForm />} />
        <Route path="jobs/:jobId/assessment" element={<AssessmentBuilder />} />
        <Route path="assessments" element={<CompanyAssessments />} />
        <Route path="applicants" element={<Applicants />} />
        <Route path="shortlisted" element={<Shortlisted />} />
        <Route path="interviews" element={<CompanyInterviews />} />
        <Route path="analytics" element={<CompanyAnalytics />} />
        {shared}
      </Route>
      <Route path="/college" element={area("college", <AppShell />)}>
        <Route index element={<CollegeDashboard />} />
        <Route path="profile" element={<CollegeProfile />} />
        <Route path="students" element={<CollegeStudents />} />
        <Route path="departments" element={<Departments />} />
        <Route path="companies" element={<CollegeCompanies />} />
        <Route path="jobs" element={<CollegeJobs />} />
        <Route path="drives" element={<Drives />} />
        <Route path="applications" element={<CollegeApplications />} />
        <Route path="interviews" element={<CollegeInterviews />} />
        <Route path="placements" element={<CollegePlacements />} />
        <Route path="reports" element={<Reports />} />
        {shared}
      </Route>
      <Route path="/admin" element={area("super_admin", <AppShell />)}>
        <Route index element={<AdminDashboard />} />
        <Route path="approvals" element={<Approvals />} />
        <Route path="users" element={<AdminUsers />} />
        <Route path="colleges" element={<OrgsPage kind="colleges" />} />
        <Route path="companies" element={<OrgsPage kind="companies" />} />
        <Route path="jobs" element={<AdminJobs />} />
        <Route path="activity" element={<AdminActivity />} />
        <Route path="billing" element={<AdminBilling />} />
        <Route path="analytics" element={<AdminAnalytics />} />
        <Route path="career/resume" element={<CareerSettings key="resume" tool="resume" />} />
        <Route path="career/interview" element={<CareerSettings key="interview" tool="interview" />} />
        <Route path="career/pricing" element={<CareerPricing />} />
        <Route path="career/analytics" element={<CareerAnalytics />} />
        {shared}
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ClerkAuthProvider>
        <MeProvider>
          <AppRoutes />
          <Toaster position="top-right" richColors />
        </MeProvider>
      </ClerkAuthProvider>
    </BrowserRouter>
  );
}
