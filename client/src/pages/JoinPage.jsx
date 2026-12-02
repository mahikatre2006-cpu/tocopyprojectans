import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { roleAtLeast } from "@boardly/shared";
import { joinWithLink, previewInvite } from "../lib/invites.js";
import { toast } from "../store/toastStore.js";

const ROLE_LABELS = { owner: "Owner", editor: "Editor", viewer: "Viewer (view only)" };

/**
 * /join/:code - what people see when they open an invite link.
 *
 * The page asks the server what the invite offers, shows it, and only joins when the user clicks
 * "Join board". Visitors who are not signed in are sent to /login first and come back here
 * afterwards (that is done by the RequireAuth guard around this route).
 *
 * `key={code}` makes React start from a clean slate if the URL changes to a different code.
 */
export default function JoinPage() {
  const { code } = useParams();
  return <JoinView key={code} code={code} />;
}

function JoinView({ code }) {
  const navigate = useNavigate();

  // What the page is doing: "loading" | "ready" | "problem"
  const [load, setLoad] = useState({ status: "loading" });
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState("");

  useEffect(() => {
    let ignore = false; // set when this page goes away, so a late answer is thrown away

    previewInvite(code)
      .then((preview) => !ignore && setLoad({ status: "ready", preview }))
      .catch((err) => !ignore && setLoad({ status: "problem", message: err.message }));

    return () => {
      ignore = true;
    };
  }, [code]);

  async function handleJoin() {
    setJoining(true);
    setJoinError("");
    try {
      const { boardId } = await joinWithLink(code);
      toast("You joined the board.");
      navigate(`/board/${boardId}`, { replace: true });
    } catch (err) {
      setJoinError(err.message);
      setJoining(false);
    }
  }

  if (load.status === "loading") return <p role="status">Checking the invite...</p>;

  if (load.status === "problem") {
    return (
      <main id="main-content" tabIndex={-1} className="join">
        <div className="pg-card join-card">
          <h1>This invite cannot be used</h1>
          <p role="alert">{load.message}</p>
          <p>Ask the owner of the board for a new link or room code.</p>
          <p className="join-actions">
            <Link className="pg-pill" to="/boards">
              Back to my boards
            </Link>
          </p>
        </div>
      </main>
    );
  }

  const { preview } = load;

  // Someone who already has this much access (or more) has nothing to join.
  const alreadyHasAccess = preview.alreadyMember && roleAtLeast(preview.currentRole, preview.role);

  return (
    <main id="main-content" tabIndex={-1} className="join">
      <div className="pg-card join-card">
        <h1>{`Join "${preview.boardName}"?`}</h1>
        <p>
          {preview.ownerName} invited you to this board as{" "}
          <strong>{ROLE_LABELS[preview.role]}</strong>.
        </p>

        {alreadyHasAccess ? (
          <>
            <p>You already have access as {ROLE_LABELS[preview.currentRole]}.</p>
            <p className="join-actions">
              <Link className="pg-pill" to={`/board/${preview.boardId}`}>
                Open the board
              </Link>
            </p>
          </>
        ) : (
          <>
            {preview.alreadyMember && (
              <p>
                You are currently {ROLE_LABELS[preview.currentRole]}; joining upgrades you to{" "}
                {ROLE_LABELS[preview.role]}.
              </p>
            )}
            {joinError && <p role="alert">{joinError}</p>}
            <p className="join-actions">
              <button type="button" className="pg-cta" onClick={handleJoin} disabled={joining}>
                {joining ? "Joining..." : "Join board"}
              </button>{" "}
              <Link to="/boards">Not now</Link>
            </p>
          </>
        )}
      </div>
    </main>
  );
}
