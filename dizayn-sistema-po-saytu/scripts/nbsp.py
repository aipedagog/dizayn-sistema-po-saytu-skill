# Короткие предлоги и союзы → неразрывный пробел, только в тексте <body>, не трогая теги, стили, скрипты и комментарии.
import re, sys
# Windows: вывод в UTF-8, иначе русский текст роняет скрипт при перехвате вывода.
for _s in (sys.stdout, sys.stderr):
    try: _s.reconfigure(encoding='utf-8', errors='replace')
    except Exception: pass
p = sys.argv[1]; t = open(p, encoding='utf-8').read()
m = re.search(r'<body[^>]*>', t, re.I)
if not m:
    sys.exit('В файле нет тега <body>, править нечего.')
head, sep, body = t[:m.start()], m.group(0), t[m.end():]
W = r'(?<![\w-])(а|и|в|к|о|с|у|я|на|но|по|за|из|от|до|об|во|со|не|для)'
parts = re.split(r'(<script.*?</script>|<style.*?</style>|<!--.*?-->|<[^>]+>)', body, flags=re.S | re.I)
n = 0
for i in range(0, len(parts), 2):
    new, k = re.subn(W + r' (?=\S)', lambda m: m.group(1) + '\u00a0', parts[i], flags=re.I)
    new, k2 = re.subn(r'(\d) (?=[₽$%])', '\\1\u00a0', new)
    parts[i] = new; n += k + k2
open(p, 'w', encoding='utf-8').write(head + sep + ''.join(parts)); print('заменено', n)
