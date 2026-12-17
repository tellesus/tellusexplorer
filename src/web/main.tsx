import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { MeResponse } from "../shared/types.ts";
import { useLoad } from "./api.ts";
import { CampaignPage } from "./pages/Campaign.tsx";
import { Home, SignIn } from "./pages/Home.tsx";
import { InvitePage } from "./pages/Invite.tsx";
import { usePath } from "./router.tsx";
import "./styles.css";

function App(): ReactNode {
	const path = usePath();
	const me = useLoad<MeResponse>("/api/me");
	if (me.loading && !me.data) return <div className="center-screen muted">Opening the atlas…</div>;
	if (!me.data) return <div className="center-screen error">Could not reach the server. {me.error?.message}</div>;

	const parts = path.split("/").filter(Boolean);
	if (parts[0] === "invite" && parts[1]) return <InvitePage code={parts[1]} me={me.data} onSignedIn={me.reload} />;
	if (!me.data.user) return <SignIn me={me.data} next={path} onSignedIn={me.reload} />;
	if (parts[0] === "c" && parts[1]) return <CampaignPage key={parts[1]} cid={parts[1]} section={parts[2] ?? "map"} arg={parts[3]} user={me.data.user} onSignedOut={me.reload} />;
	return <Home user={me.data.user} onSignedOut={me.reload} />;
}

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<App />
	</StrictMode>,
);
