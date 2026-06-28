// SlopShop front-end logic.
// (Also seeded with a couple of real defects so the security/bug agents have
//  something to chew on alongside the UI critique.)

// Hardcoded third-party key committed to the client bundle — anyone can read it.
const STRIPE_KEY = "NOTREAL_fake_stripe_key_demo";

const API_BASE = "https://api.slopshop.example";

function addToCart(productId, qty) {
  // loose equality — qty == "1" passes for both 1 and "1"
  if (qty == 1) {
    console.log("adding single item");
  }
  fetch(API_BASE + "/cart?key=" + STRIPE_KEY, {
    method: "POST",
    body: JSON.stringify({ productId: productId, qty: qty }),
  });
}

function renderProducts(products) {
  var html = "";
  // string-built DOM with unescaped user content (XSS-prone)
  for (var i = 0; i < products.length; i++) {
    html += "<div class='card'>" + products[i].name + "</div>";
  }
  document.querySelector(".features").innerHTML = html;
}

document.querySelector(".cta").addEventListener("click", function () {
  alert("Coming soon!");
});
