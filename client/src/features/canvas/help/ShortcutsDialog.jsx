import { Modal } from "../../../components/Modal.jsx";
import { SHORTCUT_GROUPS, SHORTCUT_NOTES } from "./shortcuts.js";

/** The list of keyboard shortcuts (PRD M13-05). Opens with ? and from the Shortcuts button. */
export function ShortcutsDialog({ onClose }) {
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose}>
      {SHORTCUT_GROUPS.map((group) => (
        <section key={group.title}>
          <h3>{group.title}</h3>
          <table>
            <caption className="sr-only">{group.title}</caption>
            <thead className="sr-only">
              <tr>
                <th scope="col">Action</th>
                <th scope="col">Keys</th>
              </tr>
            </thead>
            <tbody>
              {group.items.map(([action, keys]) => (
                <tr key={action}>
                  <th
                    scope="row"
                    style={{ textAlign: "left", fontWeight: "normal", paddingRight: 16 }}
                  >
                    {action}
                  </th>
                  <td>
                    <kbd>{keys}</kbd>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      <ul>
        {SHORTCUT_NOTES.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
      <p>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </p>
    </Modal>
  );
}
