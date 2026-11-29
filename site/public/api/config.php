<?php

// Settings of the contact form. Edit on the host (or set PRELOAF_CONTACT_TO when building the package).
return [
    // Address that receives the messages. Empty: messages are only stored in api/var/.
    'to' => '',
    // Sender of those e-mails; empty = web@<the site's domain>. Use an address of your own domain.
    'from' => '',
    // Every message is also kept here (messages-YYYY-MM.jsonl); the folder is closed to the web.
    'storage' => __DIR__ . '/var',
    // Messages per visitor (IP) and hour.
    'rate_limit' => 5,
];
