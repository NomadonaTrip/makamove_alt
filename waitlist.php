<?php
/**
 * Make A Move waitlist gate (makeamoveshow.com, Namecheap).
 *
 * The page's form POSTs here. Every sign-up must pass these checks, run on our server, before it is passed on:
 *   1. POST only, from our own origin
 *   2. honeypot empty and not filled in faster than a person can (failures get a fake "ok", so bots learn nothing)
 *   3. Cloudflare Turnstile token verified with Cloudflare (hostname + action pinned)
 *   4. per-IP limit
 *   5. name/email validation (same rules as the page)
 * Then it forwards to the Apps Script web app, which writes the row to the "Waitlist" Sheet.
 *
 * Secrets live OUTSIDE the web root (~/makeamoveshow.com), in ~/makeamove-private/waitlist-config.php, which returns:
 *   ['turnstile_secret' => '...', 'gate_url' => 'https://script.google.com/macros/s/.../exec', 'gate_key' => '...']
 * The Apps Script URL and gate key never appear in the page or the repo.
 */

declare(strict_types=1);

const ALLOWED_ORIGINS   = ['https://makeamoveshow.com'];
const ALLOWED_HOSTNAME  = 'makeamoveshow.com';   // must match the Turnstile widget's hostname
const TURNSTILE_ACTION  = 'waitlist';            // must match `action` in the page's turnstile.render()
const MIN_FILL_MS       = 3000;
const RATE_LIMIT_MAX    = 5;                     // sign-ups per IP...
const RATE_LIMIT_WINDOW = 3600;                  // ...per this many seconds
const NAME_RE  = '/^\p{L}[\p{L}\p{M} \'’.\-]*$/u';
const EMAIL_RE = '/^[^\s@<>"=+\-][^\s@<>"]*@[^\s@<>"]+\.[^\s@<>"]{2,}$/';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function respond(int $status, bool $ok, string $message = ''): void
{
    http_response_code($status);
    echo json_encode(['ok' => $ok, 'message' => $message]);
    exit;
}

function field(string $key): string
{
    $value = $_POST[$key] ?? '';
    return is_string($value) ? trim($value) : '';
}

$fallback = 'Something went wrong on our side. Please try again in a few minutes.';
$privateDir = dirname(__DIR__) . '/makeamove-private';

// ── 1. Method & origin ────────────────────────────────────────
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    respond(405, false, 'Method not allowed.');
}
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if ($origin !== '' && !in_array($origin, ALLOWED_ORIGINS, true)) {
    respond(403, false, 'Forbidden.');
}

// ── Config (outside the web root) ─────────────────────────────
$configPath = $privateDir . '/waitlist-config.php';
if (!is_readable($configPath)) {
    error_log('waitlist.php: config not found at ' . $configPath);
    respond(500, false, $fallback);
}
$config = require $configPath;
foreach (['turnstile_secret', 'gate_url', 'gate_key'] as $key) {
    if (empty($config[$key]) || !is_string($config[$key])) {
        error_log("waitlist.php: config missing '$key'");
        respond(500, false, $fallback);
    }
}

// ── 2. Bot traps: pretend success so bots don't adapt ─────────
if (field('website') !== '') {
    respond(200, true);
}
$startedMs = (int) field('ts');
$elapsedMs = microtime(true) * 1000 - $startedMs;
if ($startedMs <= 0 || $elapsedMs < MIN_FILL_MS || $elapsedMs > 86400000) {
    respond(200, true);
}

// ── 3. Cloudflare Turnstile ───────────────────────────────────
$token = field('cf-turnstile-response');
if ($token === '' || strlen($token) > 2048) {
    respond(400, false, 'Please wait for the security check to finish, then try again.');
}
$ip = $_SERVER['REMOTE_ADDR'] ?? '';
$verify = curl_init('https://challenges.cloudflare.com/turnstile/v0/siteverify');
curl_setopt_array($verify, [
    CURLOPT_POST           => true,
    CURLOPT_POSTFIELDS     => http_build_query(['secret' => $config['turnstile_secret'], 'response' => $token, 'remoteip' => $ip]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT        => 10,
]);
$verifyBody = curl_exec($verify);
curl_close($verify);
$result = is_string($verifyBody) ? json_decode($verifyBody, true) : null;
if (!is_array($result)) {
    error_log('waitlist.php: Turnstile verification request failed');
    respond(502, false, $fallback);
}
if (empty($result['success'])
    || ($result['hostname'] ?? '') !== ALLOWED_HOSTNAME
    || ($result['action'] ?? '') !== TURNSTILE_ACTION) {
    respond(400, false, 'Verification failed. Please refresh the page and try again.');
}

// ── 4. Rate limit per IP (hashed; stored outside the web root) ─
$rateDir = $privateDir . '/ratelimit';
if (!is_dir($rateDir)) {
    @mkdir($rateDir, 0700, true);
}
$now = time();
if (mt_rand(1, 50) === 1) {                     // now and then, sweep files nobody has touched for a day
    foreach (glob($rateDir . '/*.json') ?: [] as $old) {
        if (@filemtime($old) < $now - 86400) {
            @unlink($old);
        }
    }
}
$handle = @fopen($rateDir . '/' . hash('sha256', $ip) . '.json', 'c+');
if ($handle !== false) {
    flock($handle, LOCK_EX);
    $hits = json_decode((string) stream_get_contents($handle), true);
    $hits = array_values(array_filter(is_array($hits) ? $hits : [], fn($t) => is_int($t) && $t > $now - RATE_LIMIT_WINDOW));
    if (count($hits) >= RATE_LIMIT_MAX) {
        flock($handle, LOCK_UN);
        fclose($handle);
        respond(429, false, 'Too many sign-ups from this connection. Please try again in an hour.');
    }
    $hits[] = $now;
    ftruncate($handle, 0);
    rewind($handle);
    fwrite($handle, json_encode($hits));
    flock($handle, LOCK_UN);
    fclose($handle);
}

// ── 5. Validate ───────────────────────────────────────────────
$name  = preg_replace('/\s+/u', ' ', field('name')) ?? '';
$email = strtolower(field('email'));
if ($name === '' || mb_strlen($name) > 80 || !preg_match(NAME_RE, $name)) {
    respond(422, false, 'Use letters only in your name, like Ada Okafor-Bello.');
}
if (strlen($email) > 254 || !preg_match(EMAIL_RE, $email) || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    respond(422, false, 'Enter an email like name@example.com.');
}

// ── Forward to the Apps Script (it answers with a 302; curl follows it as a GET, which is what Apps Script expects) ─
$forward = curl_init($config['gate_url']);
curl_setopt_array($forward, [
    CURLOPT_POST           => true,
    CURLOPT_POSTFIELDS     => http_build_query(['name' => $name, 'email' => $email, 'key' => $config['gate_key']]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => true,
    CURLOPT_MAXREDIRS      => 3,
    CURLOPT_TIMEOUT        => 20,
]);
$body   = curl_exec($forward);
$status = (int) curl_getinfo($forward, CURLINFO_RESPONSE_CODE);
curl_close($forward);
$reply = is_string($body) ? json_decode($body, true) : null;

if (is_array($reply) && ($reply['ok'] ?? false) === true) {
    respond(200, true);
}
$code = is_array($reply) ? (string) ($reply['error'] ?? '') : '';
if ($code === 'busy') {
    respond(429, false, 'We\'re busy right now. Please try again in a few minutes.');
}
if ($code === 'bad_name') {
    respond(422, false, 'Use letters only in your name, like Ada Okafor-Bello.');
}
if ($code === 'bad_email') {
    respond(422, false, 'Enter an email like name@example.com.');
}
error_log("waitlist.php: Apps Script failed (HTTP $status, error '$code')");
respond(502, false, $fallback);
