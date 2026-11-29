<?php
// Root of bakery-system.zip: the system's own (sub)domain has no website, so "/" opens the admin.
// On a shared domain the website's .htaccess serves its index.html first and never reaches this.
header('Location: /admin/', true, 302);
