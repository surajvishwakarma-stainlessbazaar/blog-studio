// HTTP error from the API (or the demo mock), with its status code
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
