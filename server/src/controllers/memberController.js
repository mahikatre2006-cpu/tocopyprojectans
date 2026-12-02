/** Thin HTTP layer for the members of a board. */
export function createMemberController({ memberService }) {
  return {
    async list(req, res) {
      res.json({ members: await memberService.listMembers(req.params.boardId) });
    },

    async changeRole(req, res) {
      const { boardId, userId } = req.params;
      const member = await memberService.changeRole(boardId, userId, req.valid.body.role);
      res.json({ member });
    },

    async remove(req, res) {
      await memberService.removeMember(req.params.boardId, req.params.userId);
      res.status(204).end();
    },
  };
}
