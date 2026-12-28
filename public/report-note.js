// Shown after a report is downloaded, so people know it has a Bitcoin record and where to follow it.
export function reportNote(box, report) {
  const note = document.createElement('span');
  note.className = 'report-note';
  const link = Object.assign(document.createElement('a'), { href: '/verify', textContent: 'verify page' });
  if (report.timestamps?.length) note.append('Your report is saved. We’re now having it recorded on Bitcoin, which normally takes a few hours. Hold on to the file, then drop it on the', link, ' later on to find its Bitcoin block and date.');
  else note.append('Your report is signed and saved. It has no Bitcoin record, because the service that makes them didn’t answer. Its signatures can be checked on the', link, '.');
  box.replaceChildren(note);
}
