export type RequestUser = { userId: string; displayName: string; email: string; fullName: string | null };
/** Only call behind the Worker boundary, which strips caller-supplied identity. */
export async function getRequestUser(request: Request): Promise<RequestUser | null> {
 const userId = request.headers.get("oai-authenticated-user-id");
 const email = request.headers.get("oai-authenticated-user-email");
 if (!userId || !email) return null;
 return { userId, displayName: email, email, fullName: null };
}
