//! Vercel's official Rust runtime is an HTTP adapter; relay behavior lives in Rust.
use vercel_runtime::{Error, Request, Response, ResponseBody, run, service_fn};
#[tokio::main]
async fn main() -> Result<(), Error> {
    run(service_fn(handler)).await
}
async fn handler(req: Request) -> Result<Response<ResponseBody>, Error> {
    let method = req.method().as_str();
    let (status, cache, body) = match method {
        "OPTIONS" => (204, "no-store", String::new()),
        "GET" | "HEAD" => match tokio::task::spawn_blocking(trureturing_live::reader::read).await {
            Ok(Ok(data)) => (
                200,
                "public, max-age=0, s-maxage=3, stale-while-revalidate=5",
                if method == "HEAD" {
                    String::new()
                } else {
                    data.to_string()
                },
            ),
            _ => (
                503,
                "no-store",
                if method == "HEAD" {
                    String::new()
                } else {
                    r#"{"error":"The public observation is temporarily unavailable."}"#.into()
                },
            ),
        },
        _ => (405, "no-store", r#"{"error":"read-only endpoint"}"#.into()),
    };
    Ok(Response::builder()
        .status(status)
        .header("Access-Control-Allow-Origin", "*")
        .header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
        .header("Content-Type", "application/json; charset=utf-8")
        .header("Cache-Control", cache)
        .body(body.into())?)
}
