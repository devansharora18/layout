import { configureStore, type Middleware } from "@reduxjs/toolkit";
import layout, { LAYOUT_PERSIST_KEY, type LayoutState } from "./layoutSlice";

const persistMiddleware: Middleware = (storeAPI) => (next) => (action) => {
  const result = next(action);
  try {
    if (typeof window !== "undefined") {
      const state = storeAPI.getState() as { layout: LayoutState };
      window.localStorage.setItem(LAYOUT_PERSIST_KEY, JSON.stringify(state.layout));
    }
  } catch {
    /* private mode or quota: the tree still works for this session */
  }
  return result;
};

export const store = configureStore({
  reducer: {
    layout,
  },
  middleware: (getDefault) => getDefault().concat(persistMiddleware),
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
