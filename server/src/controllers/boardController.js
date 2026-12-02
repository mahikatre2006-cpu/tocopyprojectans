/**
 * Thin HTTP layer for boards: read the request, call the service, send the answer.
 * By the time a handler runs, the user is signed in, the input is validated, and
 * (for routes with :boardId) the user's membership is available as req.membership.
 */
export function createBoardController({ boardService, boardListService }) {
  return {
    /** The dashboard list: boards the signed-in user owns or has joined. */
    async list(req, res) {
      res.json(await boardListService.listMyBoards(req.user.id, req.valid.query));
    },

    async create(req, res) {
      const board = await boardService.createBoard(req.user.id, req.valid.body.name);
      res.status(201).json({ board });
    },

    async get(req, res) {
      const board = await boardService.getBoard(req.params.boardId, req.membership);
      res.json({ board });
    },

    async rename(req, res) {
      const { boardId } = req.params;
      const board = await boardService.renameBoard(
        boardId,
        req.valid.body.name,
        req.membership.role,
      );
      res.json({ board });
    },

    async remove(req, res) {
      await boardService.deleteBoard(req.params.boardId);
      res.status(204).end();
    },

    async leave(req, res) {
      await boardService.leaveBoard(req.membership);
      res.status(204).end();
    },
  };
}
