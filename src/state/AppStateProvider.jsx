import { useLayoutEffect, useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { appReducer } from "./appReducer";
import { appInitialState } from "./appInitialState";
import { APP_ACTIONS } from "./appActions";
import { AppStateContext } from "./AppStateContext";
import { createAppStatePersistence } from "../storage/appStateStorage";
import { createWorkoutSession } from "../storage/workoutSession";

const RESTORE = Symbol("restore-verified-state");
let lastWorkoutSession = 0;
const nextWorkoutSession = () => ++lastWorkoutSession;

function reducer(runtime, action) {
  if (action.type === RESTORE) {
    return { state: action.state, workoutSession: action.workoutSession };
  }
  const state = appReducer(runtime.state, action, runtime.workoutSession);
  return state === runtime.state ? runtime : { ...runtime, state };
}

/** React owns workout state; the web session owns IO, tokens and protection. */
export function AppStateProvider({ children }) {
  const [session] = useState(() => createAppStatePersistence());
  const persistence = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const [{ state, workoutSession }, rawDispatch] = useReducer(reducer, session, (value) => ({
    state: value.getSnapshot().mode === "ready" ? value.getSnapshot().state : appInitialState,
    workoutSession: nextWorkoutSession(),
  }));
  const previousState = useRef(state);
  const restoringState = useRef(null);
  const runtimeChange = useRef(false);

  function adopt(result, isReset = false) {
    if (result.mode !== "ready") return;
    runtimeChange.current = false;
    restoringState.current = isReset ? appInitialState : result.state;
    rawDispatch({ type: RESTORE, state: restoringState.current, workoutSession: nextWorkoutSession() });
  }

  useEffect(() => {
    const onStorage = (event) => session.handleStorageEvent(event);
    window.addEventListener("storage", onStorage);
    const result = session.startMigration();
    if (result.mode === "ready" && result.state !== previousState.current) {
      restoringState.current = result.state;
      rawDispatch({ type: RESTORE, state: result.state, workoutSession: nextWorkoutSession() });
    }
    return () => window.removeEventListener("storage", onStorage);
  }, [session]);

  useEffect(() => {
    if (previousState.current === state) return;
    previousState.current = state;
    if (restoringState.current === state) {
      restoringState.current = null;
      return;
    }
    if (runtimeChange.current) session.save(state);
  }, [state, session]);

  function dispatch(action) {
    // RESET is only available through the verified storage reset procedure.
    if (!Object.values(APP_ACTIONS).includes(action?.type) ||
        action.type === APP_ACTIONS.RESET_APP_STATE || !session.canEdit()) return;
    runtimeChange.current = true;
    rawDispatch(action);
  }

  function retryPersistence() {
    if (session.getSnapshot().mode === "migration-pending") adopt(session.retryMigration());
    else if (session.getSnapshot().mode === "ready") session.save(state);
    else if (["recovery-required", "storage-unavailable"].includes(session.getSnapshot().mode)) {
      const loaded = session.reload();
      adopt(loaded.mode === "migration-pending" ? session.retryMigration() : loaded);
    }
  }

  return (
    <AppStateContext.Provider value={{
      state,
      workoutSession,
      dispatch,
      persistence,
      isPersistenceAvailable: persistence.mode === "ready" && persistence.saveStatus === "saved",
      isWorkoutBlocked: persistence.mode !== "ready",
      retryPersistence,
      reloadProgress: () => {
        const result = session.reload();
        adopt(result.mode === "migration-pending" ? session.retryMigration() : result);
      },
      restoreLegacyProgress: () => adopt(session.restoreLegacy()),
      resetProgress: () => adopt(session.resetProgress(), true),
      exportOriginal: session.exportOriginal,
      exportMemory: () => session.exportMemory(state),
    }}>
      {children}
    </AppStateContext.Provider>
  );
}

// The session is inert during render, including StrictMode's discarded render.
export function IndexedWorkoutProvider({ databaseName, children }) {
  const [session] = useState(() => createWorkoutSession(databaseName, nextWorkoutSession));
  const persistence = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  useEffect(() => session.connect(), [session]);
  return (
    <WorkoutRuntime key={persistence.workoutSession} persistence={persistence} session={session}>
      {children}
    </WorkoutRuntime>
  );
}

// Only an adoption reinitializes the reducer. A save acknowledgement must not
// replace the runtime cycle used by an open Finish Day or Start Cycle sheet.
function WorkoutRuntime({ persistence, session, children }) {
  const [{ state, workoutSession }, rawDispatch] = useReducer(reducer, persistence, value => ({
    state: value.state, workoutSession: value.workoutSession,
  }));
  useLayoutEffect(() => session.accept(state, workoutSession), [session, state, workoutSession]);

  function dispatch(action) {
    if (session.canEdit(workoutSession) && Object.values(APP_ACTIONS).includes(action?.type) &&
        action.type !== APP_ACTIONS.RESET_APP_STATE) rawDispatch(action);
  }

  return (
    <AppStateContext.Provider value={{
      state, workoutSession, dispatch, persistence,
      isSaveUnconfirmed: persistence.dirty,
      isWorkoutBlocked: persistence.mode !== "ready",
      isPersistenceAvailable: persistence.mode === "ready" && persistence.saveStatus === "confirmed",
      retryPersistence: () => session.retry(persistence),
      recoverRecords: session.recover,
      refreshCopies: session.refreshCopies,
      reviewReset: () => session.reviewReset(persistence),
      confirmReview: () => session.confirmReview(persistence),
      cancelReview: () => session.cancelReview(persistence),
      exportAdoption: session.exportAdoption,
      exportCommitted: session.exportCommitted,
      exportMemory: session.exportMemory,
    }}>
      {children}
    </AppStateContext.Provider>
  );
}
