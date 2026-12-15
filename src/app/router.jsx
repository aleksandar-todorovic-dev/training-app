import { createBrowserRouter, Outlet, RouterProvider } from "react-router-dom";

import { useAppState } from "../state/useAppState";
import AppShell from "../components/layout/AppShell";
import ScrollToTopLayout from "./ScrollToTopLayout";

import HomePage from "../pages/HomePage";
import PlanOverviewPage from "../pages/PlanOverviewPage";
import CyclePage from "../pages/CyclePage";
import DayPage from "../pages/DayPage";
import ExercisePage from "../pages/ExercisePage";
import CorePage from "../pages/CorePage";
import GuidePage from "../pages/GuidePage";
import EndCyclePage from "../pages/EndCyclePage";
import NotFoundPage from "../pages/NotFoundPage";
import PublicInfoPage from "../pages/PublicInfoPage";

// Gate the page itself, before Day or Core can run initialization effects.
function WorkoutRoutes() {
  const { isWorkoutBlocked, persistence } = useAppState();
  return persistence.backend === "indexed" && isWorkoutBlocked ? <AppShell /> : <Outlet />;
}

// Active MVP route map.
// Warm-up and Finish day are sheet flows opened from DayPage, not standalone routes.
const router = createBrowserRouter([
  {
    element: <ScrollToTopLayout />,
    children: [
      {
        element: <WorkoutRoutes />,
        children: [
          {
            path: "/",
            element: <HomePage />,
          },
          {
            path: "/plan/:planId",
            element: <PlanOverviewPage />,
          },
          {
            path: "/plan/:planId/cycle",
            element: <CyclePage />,
          },
          {
            path: "/plan/:planId/day/:dayId",
            element: <DayPage />,
          },
          {
            path: "/plan/:planId/day/:dayId/exercise/:exerciseId",
            element: <ExercisePage />,
          },
          {
            path: "/plan/:planId/day/:dayId/core/:coreId",
            element: <CorePage />,
          },
          {
            path: "/plan/:planId/guide",
            element: <GuidePage />,
          },
          {
            path: "/plan/:planId/end-cycle",
            element: <EndCyclePage />,
          },
        ],
      },
      {
        path: "/privacy",
        element: <PublicInfoPage pageKey="privacy" />,
      },
      {
        path: "/preview-terms",
        element: <PublicInfoPage pageKey="preview-terms" />,
      },
      {
        path: "/fitness-safety",
        element: <PublicInfoPage pageKey="fitness-safety" />,
      },
      {
        path: "/contact",
        element: <PublicInfoPage pageKey="contact" />,
      },
      {
        path: "*",
        element: <NotFoundPage />,
      },
    ],
  },
]);

export default function AppRouter() {
  return <RouterProvider router={router} />;
}
