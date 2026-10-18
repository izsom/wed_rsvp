// Language switch (HU ⇄ EN): carry the personal ?t=TOKEN over to the other language's page.
document.querySelectorAll('.lang-switch').forEach((a) => { a.href += window.location.search; });
