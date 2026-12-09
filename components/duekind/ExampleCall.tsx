/** A static picture of what a call looks like, for the home page. Not a real borrower; the caption says so. */
export function ExampleCall() {
  return (
    <figure className="sh-phone sh-rise" style={{ ['--d' as string]: 2 }} aria-label="Example of a call in progress">
      <div className="sh-phone-head">
        <span className="sh-avatar" aria-hidden="true">A</span>
        <div><b>Asha · DueKind</b><small>Collections agent · English</small></div>
        <span className="live">Live</span>
      </div>
      <div className="sh-wave" aria-hidden="true">
        {Array.from({ length: 34 }, (_, i) => <i key={i} style={{ ['--i' as string]: i, animationDuration: `${1 + ((i * 37) % 7) / 10}s` }} />)}
      </div>
      <div className="sh-msgs">
        <div className="sh-msg a">Hi, this is Asha from Kosh Finance. Am I speaking with Imran?</div>
        <div className="sh-msg b">Yes, speaking.</div>
        <div className="sh-msg a">Thanks, Imran. For your security, could you confirm your year of birth?</div>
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
