/** A static picture of what a call looks like, for the home page. Not a real borrower; the caption says so. */
export function ExampleCall() {
  return (
    <figure className="sh-phone sh-rise" style={{ ['--d' as string]: 2 }} aria-label="Example of a call in progress">
      <div className="sh-phone-head">
        <span className="sh-avatar" aria-hidden="true">A</span>
        <div><b>Asha · DueKind</b><small>calling a borrower in Hinglish</small></div>
        <span className="live">Live</span>
      </div>
      <div className="sh-wave" aria-hidden="true">
        {Array.from({ length: 34 }, (_, i) => <i key={i} style={{ ['--i' as string]: i, animationDuration: `${1 + ((i * 37) % 7) / 10}s` }} />)}
      </div>
      <div className="sh-msgs">
        <div className="sh-msg a">Namaste, main Asha bol rahi hoon, Kosh Finance se. Kya meri baat Imran ji se ho rahi hai?</div>
        <div className="sh-msg b">Haan, boliye.</div>
        <div className="sh-msg a">Shukriya. Suraksha ke liye, kya aap apna janm ka saal bata sakte hain?</div>
      </div>
      <div className="sh-checks">
        <span className="sh-check">Identity checked by the server</span>
        <span className="sh-check">Guard read every line</span>
        <span className="sh-check">No debt talk yet</span>
      </div>
      <figcaption>Example call, written for this page. Try a real one below.</figcaption>
    </figure>
  );
}
export default ExampleCall;
