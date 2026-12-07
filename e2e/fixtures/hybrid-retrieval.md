# Hybrid retrieval

Retrieval-augmented generation answers a question by first retrieving relevant passages from a document collection and then asking a language model to answer using only those passages. The quality of the answer depends heavily on retrieval.

## Keyword search

Keyword search ranks passages by the query terms they contain. Full-text engines such as PostgreSQL rank matches with functions like `ts_rank_cd`, which rewards documents where query terms appear frequently and close together. Keyword search is precise for exact names, error codes and identifiers, but it misses passages that use different words for the same idea.

## Vector search

Vector search embeds the query and every passage as vectors and ranks passages by cosine similarity. It finds paraphrases and related concepts, but it can rank a passage highly even when an exact term the user typed is missing.

## Reciprocal rank fusion

Reciprocal rank fusion (RRF) combines several ranked lists without having to calibrate their scores. Each passage receives the sum of `1 / (k + rank)` over the lists it appears in, where `rank` is its 1-based position and `k` is a constant, commonly 60.

Because RRF only uses ranks, a passage that appears near the top of both the keyword and the vector list usually ends up first, and a passage found by only one method can still be included. The fused scores are small numbers and are only meaningful relative to each other.

## Citations

Citations connect each statement in an answer to the passage that supports it. Showing the cited text next to the answer lets a reader verify the claim instead of trusting the model.
