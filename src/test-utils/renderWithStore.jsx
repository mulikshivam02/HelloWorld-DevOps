import { configureStore } from "@reduxjs/toolkit"
import { render } from "@testing-library/react"
import { Provider } from "react-redux"
import { MemoryRouter } from "react-router-dom"

import rootReducer from "../reducer"

// Renders `ui` inside a Redux store (the app's reducers, with the given slices
// overridden) and a router.
export function renderWithStore(ui, { auth = {}, profile = {}, cart = {} } = {}) {
  const store = configureStore({
    reducer: rootReducer,
    preloadedState: {
      auth: { signupData: null, loading: false, token: null, ...auth },
      profile: { user: null, loading: false, ...profile },
      cart: { cart: [], total: 0, totalItems: 0, ...cart },
    },
  })
  return {
    store,
    ...render(
      <Provider store={store}>
        <MemoryRouter>{ui}</MemoryRouter>
      </Provider>
    ),
  }
}
