import { AccessGate } from "./components/Access/AccessGate";
import { ApplicationShell } from "./components/Application";

export function App() {
  return (
    <AccessGate>
      <ApplicationShell />
    </AccessGate>
  );
}
