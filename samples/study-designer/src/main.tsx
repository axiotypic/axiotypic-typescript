import { useForm } from '@tanstack/react-form'
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Link,
  Outlet,
  redirect,
  RouterProvider,
} from '@tanstack/react-router'
import { createRoot } from 'react-dom/client'
import { useRef, useState } from 'react'
import { Causal } from './causal.tsx'
import { initialEditor } from './editor.ts'
import { Icon } from './icon.tsx'
import { Power } from './power.tsx'
import { defaults } from './inputs.ts'
import { AnalysisPage } from './analysis-page.tsx'

// The forms outlive the route components. Switching pages preserves even incomplete edits.
function useForms() {
  const power = useForm({ defaultValues: defaults })
  const causal = useForm({ defaultValues: { editor: initialEditor } })
  return { power, causal }
}

export type Forms = ReturnType<typeof useForms>
const root = createRootRouteWithContext<Forms>()({ component: Layout })
const home = createRoute({
  getParentRoute: () => root,
  path: '/',
  beforeLoad: () => redirect({ to: '/power', replace: true }),
})
const power = createRoute({
  getParentRoute: () => root,
  path: '/power',
  component: () => <Power form={root.useRouteContext().power} />,
})
const causal = createRoute({
  getParentRoute: () => root,
  path: '/causal',
  component: function CausalPage() {
    const form = root.useRouteContext().causal
    return (
      <AnalysisPage form={form}>
        <Causal form={form} />
      </AnalysisPage>
    )
  },
})

const routeTree = root.addChildren([home, power, causal])
function createStudyRouter(context: Forms) {
  return createRouter({ routeTree, context })
}
declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createStudyRouter>
  }
}

function Layout() {
  const about = useRef<HTMLDialogElement>(null)
  return (
    <>
      <header>
        <div className="wrap bar">
          <div className="brand">
            <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
              <rect width="34" height="34" rx="9" fill="currentColor" />
              <path d="M9 24v-6m8 6V9m8 15V14" stroke="white" strokeWidth="4" strokeLinecap="round" />
            </svg>
            Study Designer
          </div>
          <nav aria-label="Study Designer">
            <Link to="/power">
              <Icon name="chart" /> Power and assurance
            </Link>
            <Link to="/causal">
              <Icon name="graph" /> Causal graph
            </Link>
          </nav>
          <button type="button" className="about" onClick={() => about.current?.showModal()}>
            <Icon name="help" /> About
          </button>
        </div>
      </header>
      <main className="wrap">
        <Outlet />
      </main>
      <dialog ref={about} aria-labelledby="about-title">
        <h2 id="about-title">About Study Designer</h2>
        <p>Plan a study, compare the chances of finding a gain or sketch a question about cause and effect.</p>
        <p>Calculations run in your browser. Your entries stay on this device and clear when you reload.</p>
        <form method="dialog">
          <button>Close</button>
        </form>
      </dialog>
    </>
  )
}

function App() {
  const forms = useForms()
  const [router] = useState(() => createStudyRouter(forms))
  return <RouterProvider router={router} />
}

const element = document.getElementById('root')
if (!element) throw new Error('Missing application root.')
createRoot(element).render(<App />)
