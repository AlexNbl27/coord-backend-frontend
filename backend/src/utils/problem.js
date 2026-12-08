export function createProblemSender(catalog) {
  return function sendTypedProblem(res, kind, { title, detail } = {}) {
    const [status, defaultTitle] = catalog[kind];
    const body = { type: `/errors/${kind}`, title: title ?? defaultTitle, status };
    if (detail) body.detail = detail;
    body.message = detail ?? body.title;
    return res.status(status).type('application/problem+json').json(body);
  };
}
