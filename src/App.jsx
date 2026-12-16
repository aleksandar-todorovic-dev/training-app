import AppRouter from "./app/router";
import { IndexedWorkoutProvider } from "./state/AppStateProvider";
import { LocaleProvider } from "./i18n/LocaleProvider";

/**
 * Root app composition.
 *
 * Runtime note:
 * IndexedWorkoutProvider wraps the router so every route can read runtime state and
 * dispatch workout-flow actions through `useAppState`.
 */
export default function App() {
  return (
    <LocaleProvider>
      <IndexedWorkoutProvider databaseName="cycle-coach-workouts">
        <AppRouter />
      </IndexedWorkoutProvider>
    </LocaleProvider>
  );
}
