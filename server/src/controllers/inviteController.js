/**
 * Thin HTTP layer for invites (owner management + using an invite).
 * Routes with :boardId run after requireBoardAccess; the code in the URL is handled by the service.
 */
export function createInviteController({ inviteService }) {
  return {
    // --- owner: manage the invites of a board
    async create(req, res) {
      const invite = await inviteService.createInvite(
        req.params.boardId,
        req.user.id,
        req.valid.body,
      );
      res.status(201).json({ invite });
    },

    async list(req, res) {
      res.json({ invites: await inviteService.listInvites(req.params.boardId) });
    },

    async revoke(req, res) {
      await inviteService.revokeInvite(req.params.boardId, req.params.inviteId);
      res.status(204).end();
    },

    // --- anyone signed in: look at an invite, then use it
    async preview(req, res) {
      res.json(await inviteService.previewInvite(req.user.id, req.params.code));
    },

    // The code arrives in the URL (/invites/:code/join) ...
    async joinFromLink(req, res) {
      res.json(await inviteService.redeemInvite(req.user.id, req.params.code));
    },

    // ... or in the body when someone types a room code (POST /join).
    async joinFromCode(req, res) {
      res.json(await inviteService.redeemInvite(req.user.id, req.valid.body.code));
    },
  };
}
